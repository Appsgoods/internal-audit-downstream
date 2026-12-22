import type { Context, Next } from "hono";
import { verify } from "hono/jwt";
import { isMenuAllowed } from "../lib/menu-permissions";

export type Env = {
  Bindings: {
    DB: D1Database;
    EVIDENCE_BUCKET: R2Bucket;
    JWT_SECRET: string;
    ALLOWED_ORIGINS?: string;
    // Opsional: URL frontend untuk tautan reset password (default origin Pages).
    APP_BASE_URL?: string;
    BOOTSTRAP_ADMIN_EMAIL?: string;
    BOOTSTRAP_ADMIN_PASSWORD?: string;
  };
  Variables: {
    user: {
      id: string;
      nama: string;
      email: string;
      role: "Admin" | "Auditor" | "PIC";
      departemen?: string | null;
      jabatan?: string | null;
      // 'readonly' = akun Manajemen: role tersimpan Auditor, tetapi semua
      // mutasi ditolak di middleware ini (lihat auth()).
      access_mode?: string;
      // Level jabatan berjenjang (staff/supervisor/manager/admin/pic) di atas role lama.
      job_level?: string | null;
      // 1 = akun Mode Demo Portofolio (fiktif); scope datanya terpisah dari data asli.
      is_demo?: number;
    };
  };
};

// Middleware: wajib login, lalu re-fetch user dari DB agar akun nonaktif langsung ditolak
export async function auth(c: Context<Env>, next: Next) {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET.length < 32) {
    return c.json({ message: "Konfigurasi keamanan server belum lengkap" }, 503);
  }
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ message: "Silakan login" }, 401);
  }

  let payload: { id?: unknown; sv?: unknown };
  try {
    payload = (await verify(header.slice(7), c.env.JWT_SECRET, "HS256")) as { id?: unknown; sv?: unknown };
  } catch {
    return c.json({ message: "Sesi tidak valid atau sudah berakhir" }, 401);
  }

  if (typeof payload.id !== "string" || !payload.id) {
    return c.json({ message: "Token tidak valid" }, 401);
  }
  if (typeof payload.sv !== "number" || !Number.isInteger(payload.sv)) {
    return c.json({ message: "Sesi berakhir. Silakan login kembali." }, 401);
  }

  const row = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, jabatan, access_mode, job_level, is_demo, session_version FROM users WHERE id = ? AND is_active = 1"
  ).bind(payload.id).first<Env["Variables"]["user"] & { session_version: number }>();

  if (!row) {
    return c.json({ message: "Akun tidak aktif atau tidak ditemukan" }, 401);
  }
  if (row.session_version !== payload.sv) {
    return c.json({ message: "Sesi berakhir. Silakan login kembali." }, 401);
  }

  // Akun Manajemen (Auditor + access_mode readonly): hanya boleh membaca.
  // Mutasi personal tetap diizinkan (profil, password, presence, notifikasi
  // dibaca, saved views) agar akunnya tetap nyaman dipakai sehari-hari.
  const accessMode = row.access_mode ?? "normal";
  const path = c.req.path;
  if (accessMode === "readonly") {
    const method = c.req.method.toUpperCase();
    const isRead = ["GET", "HEAD", "OPTIONS"].includes(method);
    const isPersonal =
      (method === "POST" && path === "/api/auth/presence") ||
      (method === "PATCH" && (path === "/api/auth/me" || path === "/api/auth/password" || path.startsWith("/api/notifications/"))) ||
      path.startsWith("/api/saved-views");
    if (!isRead && !isPersonal) {
      return c.json({ message: "Akun Manajemen bersifat read-only. Anda hanya dapat melihat data." }, 403);
    }
  }

  // Izin per menu dari Super Admin (default semua terbuka sesuai peran).
  // Admin pemilik selalu penuh; jalur personal (auth, branding, settings,
  // saved-views, master lintas form) tidak dibatasi di sini.
  if (row.role !== "Admin") {
    const allowed = await isMenuAllowed(c.env.DB, row.role, accessMode, path);
    if (!allowed) {
      return c.json({ message: "Menu ini tidak diizinkan untuk akun Anda. Hubungi Super Admin." }, 403);
    }
  }

  c.set("user", {
    id: row.id,
    nama: row.nama,
    email: row.email,
    role: row.role,
    departemen: row.departemen,
    jabatan: row.jabatan ?? null,
    access_mode: accessMode,
    job_level: row.job_level ?? null,
    is_demo: row.is_demo === 1 ? 1 : 0,
  });
  await next();
}

// Middleware: batasi akses berdasarkan role
export const allow = (...roles: Array<"Admin" | "Auditor" | "PIC">) =>
  async (c: Context<Env>, next: Next) => {
    const user = c.get("user");
    if (!user || !roles.includes(user.role)) {
      return c.json({ message: "Akses ditolak" }, 403);
    }
    await next();
  };
