import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auth } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { createToken } from "../lib/jwt";
import { isValidEmail } from "../lib/validation";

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
  const attempt = await c.env.DB.prepare(
    "SELECT failed_count, locked_until FROM login_attempts WHERE email = ?"
  ).bind(email).first<{ failed_count: number; locked_until: string | null }>();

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
      `INSERT INTO login_attempts (email, failed_count, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until`
    ).bind(email, nextCount, lockedUntil).run();
    return c.json({ message: lockedUntil
      ? `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.`
      : "Email atau password salah" }, lockedUntil ? 429 : 401);
  }

  await c.env.DB.prepare("DELETE FROM login_attempts WHERE email = ?").bind(email).run();
  const token = await createToken(user.id, c.env.JWT_SECRET);
  return c.json({ token, user: {
    id: user.id, nama: user.nama, email: user.email, role: user.role, departemen: user.departemen,
  } });
});

// Pendaftaran publik hanya boleh membuat akun PIC. Hak Auditor/Admin diberikan Admin.
app.post("/register", async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  if (!nama || !email || !password) return c.json({ message: "Data tidak lengkap" }, 400);
  if (!isValidEmail(email)) return c.json({ message: "Email tidak valid" }, 400);
  if (password.length < 10) return c.json({ message: "Password minimal 10 karakter" }, 400);
  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);
  const id = crypto.randomUUID();
  const hash = await hashPassword(password);
  try {
    await c.env.DB.prepare(
      "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 'PIC', 1, ?)"
    ).bind(id, nama, email, hash, new Date().toISOString()).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("UNIQUE")) {
      return c.json({ message: "Email sudah terdaftar" }, 409);
    }
    throw error;
  }
  return c.json({ message: "Pendaftaran berhasil, silakan login" }, 201);
});

app.get("/me", auth, async (c) => c.json({ data: c.get("user") }));
export default app;
