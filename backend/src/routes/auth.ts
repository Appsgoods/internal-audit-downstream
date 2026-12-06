import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auth } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { createToken } from "../lib/jwt";
import { isValidEmail } from "../lib/validation";

const app = new Hono<Env>();

const MAX_FAILED = 5;
const LOCK_MINUTES = 5;
const ATTEMPT_WINDOW_MINUTES = 15;
const IP_WINDOW_SECONDS = 5 * 60;
const MAX_IP_FAILED = 20;
const MAX_REGISTRATIONS_PER_IP = 5;

async function hashIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// POST /api/auth/login
app.post("/login", async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>().catch(() => ({
    email: undefined,
    password: undefined,
  }));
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

  await c.env.DB.prepare(
    "DELETE FROM login_attempts WHERE locked_until IS NULL OR locked_until <= ?"
  ).bind(nowIso).run();
  const storedAttempt = await c.env.DB.prepare(
    "SELECT failed_count, locked_until FROM login_attempts WHERE email = ?"
  ).bind(email).first<{ failed_count: number; locked_until: string | null }>();

  if (storedAttempt && storedAttempt.failed_count >= MAX_FAILED &&
      storedAttempt.locked_until && storedAttempt.locked_until > nowIso) {
    const sisaMenit = Math.ceil(
      (new Date(storedAttempt.locked_until).getTime() - now.getTime()) / 60000
    );
    return c.json({ message: `Akun terkunci sementara. Coba lagi dalam ${sisaMenit} menit.` }, 429);
  }

  const clientIp = c.req.header("CF-Connecting-IP");
  const ipWindowStart = Math.floor(now.getTime() / 1000 / IP_WINDOW_SECONDS) * IP_WINDOW_SECONDS;
  if (clientIp) {
    await c.env.DB.prepare(
      "DELETE FROM login_ip_attempts WHERE window_start < ?"
    ).bind(ipWindowStart).run();
    const ipHash = await hashIp(clientIp);
    const ipAttempt = await c.env.DB.prepare(
      "SELECT failed_count FROM login_ip_attempts WHERE ip_hash = ? AND window_start = ?"
    ).bind(ipHash, ipWindowStart).first<{ failed_count: number }>();
    if ((ipAttempt?.failed_count ?? 0) >= MAX_IP_FAILED) {
      return c.json({ message: "Terlalu banyak percobaan login dari jaringan ini. Coba lagi beberapa menit." }, 429);
    }
  }

  // Pending registrations do not block initial Admin setup.
  const userCount = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE is_deleted = 0 AND approval_status = 'approved'"
  )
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
    "SELECT id, nama, email, password_hash, role, departemen, is_active, approval_status, session_version FROM users WHERE email = ? AND is_deleted = 0"
  ).bind(email).first<any>();

  let passwordOk = false;
  if (user && user.approval_status === "approved" && user.is_active === 1) {
    passwordOk = await verifyPassword(password, user.password_hash);
  }

  if (user?.approval_status === "pending" && await verifyPassword(password, user.password_hash)) {
    return c.json({ message: "Pendaftaran Anda sedang menunggu persetujuan Admin." }, 403);
  }

  if (!user || user.is_active !== 1 || !passwordOk) {
    // Catat percobaan gagal
    const newLockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60000).toISOString();
    const attemptWindowEnds = new Date(now.getTime() + ATTEMPT_WINDOW_MINUTES * 60000).toISOString();
    const updatedAttempt = await c.env.DB.prepare(
      `INSERT INTO login_attempts (email, failed_count, locked_until) VALUES (?, 1, ?)
       ON CONFLICT(email) DO UPDATE SET
         failed_count = CASE
           WHEN login_attempts.locked_until IS NULL OR login_attempts.locked_until <= ? THEN 1
           ELSE login_attempts.failed_count + 1
         END,
         locked_until = CASE
           WHEN (CASE
             WHEN login_attempts.locked_until IS NULL OR login_attempts.locked_until <= ? THEN 1
             ELSE login_attempts.failed_count + 1
           END) >= ? THEN ?
           ELSE ?
         END
       RETURNING failed_count, locked_until`
    ).bind(email, attemptWindowEnds, nowIso, nowIso, MAX_FAILED, newLockedUntil, attemptWindowEnds)
      .first<{ failed_count: number; locked_until: string | null }>();

    if (clientIp) {
      const ipHash = await hashIp(clientIp);
      await c.env.DB.prepare(
        `INSERT INTO login_ip_attempts (ip_hash, window_start, failed_count)
         VALUES (?, ?, 1)
         ON CONFLICT(ip_hash, window_start)
         DO UPDATE SET failed_count = failed_count + 1`
      ).bind(ipHash, ipWindowStart).run();
    }

    if ((updatedAttempt?.failed_count ?? 0) >= MAX_FAILED) {
      return c.json(
        { message: `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.` },
        429
      );
    }
    return c.json({ message: "Email atau password salah" }, 401);
  }

  // Sukses - reset counter
  await c.env.DB.prepare("DELETE FROM login_attempts WHERE email = ?").bind(email).run();

  const token = await createToken(user.id, c.env.JWT_SECRET, user.session_version);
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
app.post("/register", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
  const nama = typeof body.nama === "string" ? body.nama.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const departemen = typeof body.departemen === "string" ? body.departemen.trim() : "";

  if (!nama || nama.length > 160 || !email || !password) {
    return c.json({ message: "Nama, email, dan password wajib diisi; nama maksimal 160 karakter" }, 400);
  }
  if (!isValidEmail(email)) return c.json({ message: "Format email tidak valid" }, 400);
  if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
    return c.json({ message: "Password harus 12-72 byte" }, 400);
  }
  if (departemen.length > 200) return c.json({ message: "Departemen maksimal 200 karakter" }, 400);

  const clientIp = c.req.header("CF-Connecting-IP");
  if (clientIp) {
    const windowStart = Math.floor(Date.now() / 1000 / IP_WINDOW_SECONDS) * IP_WINDOW_SECONDS;
    await c.env.DB.prepare(
      "DELETE FROM registration_ip_attempts WHERE window_start < ?"
    ).bind(windowStart).run();
    const ipHash = await hashIp(clientIp);
    const attempt = await c.env.DB.prepare(
      `INSERT INTO registration_ip_attempts (ip_hash, window_start, request_count)
       VALUES (?, ?, 1)
       ON CONFLICT(ip_hash, window_start)
       DO UPDATE SET request_count = request_count + 1
       RETURNING request_count`
    ).bind(ipHash, windowStart).first<{ request_count: number }>();
    if ((attempt?.request_count ?? 0) > MAX_REGISTRATIONS_PER_IP) {
      return c.json({ message: "Terlalu banyak permintaan pendaftaran. Coba lagi dalam beberapa menit." }, 429);
    }
  }

  const exists = await c.env.DB.prepare(
    "SELECT id FROM users WHERE email = ?"
  ).bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);

  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  try {
    await c.env.DB.prepare(
      `INSERT INTO users
       (id, nama, email, password_hash, role, departemen, is_active, approval_status, created_at)
       VALUES (?, ?, ?, ?, 'PIC', ?, 0, 'pending', ?)`
    ).bind(id, nama, email, passwordHash, departemen || null, new Date().toISOString()).run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE")) {
      return c.json({ message: "Email sudah terdaftar" }, 409);
    }
    throw error;
  }

  return c.json({
    message: "Pendaftaran berhasil. Akun menunggu persetujuan Admin sebelum dapat digunakan.",
  }, 201);
});

// GET /api/auth/me - cek sesi
app.get("/me", auth, async (c) => {
  return c.json({ data: c.get("user") });
});

export default app;
