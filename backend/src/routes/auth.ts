import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auth } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { createToken } from "../lib/jwt";
import { isValidEmail } from "../lib/validation";
import { writeLog } from "../lib/audit";

const app = new Hono<Env>();
const MAX_FAILED = 5;
const LOCK_MINUTES = 5;

app.post("/login", async (c) => {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET.length < 32) return c.json({ message: "Konfigurasi keamanan server belum lengkap" }, 503);
  const body: { email?: string; password?: string } =
    await c.req.json<{ email?: string; password?: string }>().catch(() => ({} as { email?: string; password?: string }));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!email || !password) return c.json({ message: "Email dan password wajib diisi" }, 400);
  if (!isValidEmail(email)) return c.json({ message: "Format email tidak valid" }, 400);

  const now = new Date();
  const nowIso = now.toISOString();
  // Kunci percobaan per (email + IP) supaya akun korban tidak bisa dikunci dari jaringan lain.
  const ip = c.req.header("CF-Connecting-IP")
    || c.req.header("X-Forwarded-For")?.split(",")[0].trim()
    || "unknown";
  const attemptKey = `${email}|${ip}`;
  const attempt = await c.env.DB.prepare(
    "SELECT failed_count, locked_until FROM login_attempts_v2 WHERE key = ?"
  ).bind(attemptKey).first<{ failed_count: number; locked_until: string | null }>();

  if (attempt?.locked_until && attempt.locked_until > nowIso) {
    const minutes = Math.ceil((new Date(attempt.locked_until).getTime() - now.getTime()) / 60000);
    return c.json({ message: `Akun terkunci sementara. Coba lagi dalam ${minutes} menit.` }, 429);
  }

  const userCount = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if ((userCount?.n ?? 0) === 0) {
    const bootEmail = c.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase().trim();
    const bootPass = c.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (bootEmail && bootPass && bootEmail === email && bootPass === password) {
      const hash = await hashPassword(password);
      try {
        await c.env.DB.prepare(
          "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 'Admin', 1, ?)"
        ).bind(crypto.randomUUID(), "Admin", email, hash, nowIso).run();
      } catch (error) {
        if (!String((error as Error)?.message || "").includes("UNIQUE")) throw error;
      }
    }
  }

  const user = await c.env.DB.prepare(
    "SELECT id, nama, email, password_hash, role, departemen, is_active FROM users WHERE email = ?"
  ).bind(email).first<any>();
  const passwordOk = !!user && user.is_active === 1 && await verifyPassword(password, user.password_hash);

  if (!passwordOk) {
    const previousCount = attempt?.locked_until && attempt.locked_until <= nowIso ? 0 : (attempt?.failed_count ?? 0);
    const nextCount = previousCount + 1;
    const lockedUntil = nextCount >= MAX_FAILED
      ? new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString() : null;
    await c.env.DB.prepare(
      `INSERT INTO login_attempts_v2 (key, failed_count, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until`
    ).bind(attemptKey, nextCount, lockedUntil).run();
    return c.json({ message: lockedUntil
      ? `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.`
      : "Email atau password salah" }, lockedUntil ? 429 : 401);
  }

  await c.env.DB.prepare("DELETE FROM login_attempts_v2 WHERE key = ?").bind(attemptKey).run();
  const token = await createToken(user.id, c.env.JWT_SECRET);
  return c.json({ token, user: {
    id: user.id, nama: user.nama, email: user.email, role: user.role, departemen: user.departemen,
  } });
});

// Pendaftaran publik hanya boleh membuat akun PIC dan harus disetujui Admin sebelum bisa login.
app.post("/register", async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!nama || !email || !password) return c.json({ message: "Data tidak lengkap" }, 400);
  if (nama.length > 120) return c.json({ message: "Nama terlalu panjang" }, 400);
  if (!isValidEmail(email)) return c.json({ message: "Email tidak valid" }, 400);
  if (password.length < 10) return c.json({ message: "Password minimal 10 karakter" }, 400);

  const ip = c.req.header("CF-Connecting-IP")
    || c.req.header("X-Forwarded-For")?.split(",")[0].trim()
    || "unknown";
  const now = new Date();
  const nowIso = now.toISOString();
  const regKey = `register|${ip}`;
  const regAttempt = await c.env.DB.prepare(
    "SELECT failed_count, locked_until FROM login_attempts_v2 WHERE key = ?"
  ).bind(regKey).first<{ failed_count: number; locked_until: string | null }>();
  if (regAttempt?.locked_until && regAttempt.locked_until > nowIso) {
    const minutes = Math.ceil((new Date(regAttempt.locked_until).getTime() - now.getTime()) / 60000);
    return c.json({ message: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${minutes} menit.` }, 429);
  }
  const prevReg = regAttempt?.locked_until && regAttempt.locked_until <= nowIso ? 0 : (regAttempt?.failed_count ?? 0);
  const nextReg = prevReg + 1;
  const regLocked = nextReg >= 10 ? new Date(now.getTime() + 10 * 60000).toISOString() : null;
  await c.env.DB.prepare(
    `INSERT INTO login_attempts_v2 (key, failed_count, locked_until) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until`
  ).bind(regKey, nextReg, regLocked).run();
  if (regLocked) return c.json({ message: "Terlalu banyak percobaan pendaftaran. Coba lagi dalam 10 menit." }, 429);

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);
  const id = crypto.randomUUID();
  const hash = await hashPassword(password);
  try {
    await c.env.DB.prepare(
      "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 'PIC', 0, ?)"
    ).bind(id, nama, email, hash, nowIso).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("UNIQUE")) {
      return c.json({ message: "Email sudah terdaftar" }, 409);
    }
    throw error;
  }
  return c.json({ message: "Pendaftaran berhasil. Akun Anda menunggu persetujuan Admin sebelum dapat login." }, 201);
});

app.get("/me", auth, async (c) => c.json({ data: c.get("user") }));

app.patch("/password", auth, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const current = String(body.current_password || "");
  const next = String(body.new_password || "");
  if (!current || !next) return c.json({ message: "Password saat ini dan password baru wajib diisi" }, 400);
  if (next.length < 10) return c.json({ message: "Password baru minimal 10 karakter" }, 400);
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ? AND is_active = 1")
    .bind(user.id).first<{ password_hash: string }>();
  if (!row) return c.json({ message: "Akun tidak ditemukan" }, 404);
  if (!(await verifyPassword(current, row.password_hash))) {
    return c.json({ message: "Password saat ini salah" }, 400);
  }
  if (await verifyPassword(next, row.password_hash)) {
    return c.json({ message: "Password baru tidak boleh sama dengan password lama" }, 400);
  }
  await c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
    .bind(await hashPassword(next), user.id).run();
  await writeLog(c.env.DB, user, "CHANGE_PASSWORD", "Mengubah password akun sendiri");
  return c.json({ message: "Password berhasil diubah" });
});

export default app;
