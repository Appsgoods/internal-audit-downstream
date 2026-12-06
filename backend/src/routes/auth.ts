import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auth } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { createToken } from "../lib/jwt";
import { isValidEmail } from "../lib/validation";

const app = new Hono<Env>();

const MAX_FAILED = 5;
const LOCK_MINUTES = 5;

// POST /api/auth/login
app.post("/login", async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>().catch((): { email?: string; password?: string } => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!email || !password) {
    return c.json({ message: "Email dan password wajib diisi" }, 400);
  }
  if (!isValidEmail(email)) {
    return c.json({ message: "Format email tidak valid" }, 400);
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Cek rate limit
  const attempt = await c.env.DB.prepare(
    "SELECT failed_count, locked_until FROM login_attempts WHERE email = ?"
  ).bind(email).first<{ failed_count: number; locked_until: string | null }>();

  if (attempt?.locked_until && attempt.locked_until > nowIso) {
    const sisaMenit = Math.ceil(
      (new Date(attempt.locked_until).getTime() - now.getTime()) / 60000
    );
    return c.json({ message: `Akun terkunci sementara. Coba lagi dalam ${sisaMenit} menit.` }, 429);
  }

  // Bootstrap admin: jika belum ada user sama sekali, buat admin dari env
  const userCount = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users")
    .first<{ n: number }>();
  if ((userCount?.n ?? 0) === 0) {
    const bootEmail = c.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase().trim();
    const bootPass = c.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (bootEmail && bootPass && bootEmail === email && bootPass === password) {
      try {
        const hash = await hashPassword(password);
        await c.env.DB.prepare(
          "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 'Admin', 1, ?)"
        ).bind(crypto.randomUUID(), "Admin", email, hash, nowIso).run();
      } catch (e: any) {
        // Abaikan jika ada request paralel yang sudah membuat admin lebih dulu
        if (!String(e?.message || "").includes("UNIQUE")) throw e;
      }
    }
  }

  // Cari user
  const user = await c.env.DB.prepare(
    "SELECT id, nama, email, password_hash, role, departemen, is_active FROM users WHERE email = ?"
  ).bind(email).first<any>();

  let passwordOk = false;
  if (user && user.is_active === 1) {
    passwordOk = await verifyPassword(password, user.password_hash);
  }

  if (!user || user.is_active !== 1 || !passwordOk) {
    // Catat percobaan gagal
    const nextCount = (attempt?.failed_count ?? 0) + 1;
    const lockedUntil =
      nextCount >= MAX_FAILED
        ? new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString()
        : null;

    if (attempt) {
      await c.env.DB.prepare(
        "UPDATE login_attempts SET failed_count = ?, locked_until = ? WHERE email = ?"
      ).bind(nextCount, lockedUntil, email).run();
    } else {
      await c.env.DB.prepare(
        "INSERT INTO login_attempts (email, failed_count, locked_until) VALUES (?, ?, ?)"
      ).bind(email, nextCount, lockedUntil).run();
    }

    if (lockedUntil) {
      return c.json(
        { message: `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.` },
        429
      );
    }
    return c.json({ message: "Email atau password salah" }, 401);
  }

  // Sukses - reset counter
  await c.env.DB.prepare("DELETE FROM login_attempts WHERE email = ?").bind(email).run();

  const token = await createToken(user.id, c.env.JWT_SECRET);
  return c.json({
    token,
    user: {
      id: user.id,
      nama: user.nama,
      email: user.email,
      role: user.role,
      departemen: user.departemen,
    },
  });
});
// POST /api/auth/register - Pendaftaran mandiri PIC/Auditor
app.post("/register", async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const role = String(body.role || "PIC"); // Default PIC

  if (!nama || !email || !password) return c.json({ message: "Data tidak lengkap" }, 400);
  if (!isValidEmail(email)) return c.json({ message: "Email tidak valid" }, 400);
  if (password.length < 6) return c.json({ message: "Password minimal 6 karakter" }, 400);
  if (!["PIC", "Auditor"].includes(role)) return c.json({ message: "Role tidak valid" }, 400);

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);

  const hash = await hashPassword(password);
  const id = crypto.randomUUID();
  
  await c.env.DB.prepare(
    "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)"
  ).bind(id, nama, email, hash, role, new Date().toISOString()).run();

  return c.json({ message: "Pendaftaran berhasil, silakan login" }, 201);
});

// GET /api/auth/me - cek sesi
app.get("/me", auth, async (c) => {
  return c.json({ data: c.get("user") });
});

export default app;
