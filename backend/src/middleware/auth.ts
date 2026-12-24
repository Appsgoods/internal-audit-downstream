import type { Context, Next } from "hono";
import { verify } from "hono/jwt";
import { isMenuAllowed } from "../lib/menu-permissions";
import { cacheGetJson, cachePutJson, sessionEpochKey, sessionRowKey } from "../lib/cache";

export type Env = {
  Bindings: {
    DB: D1Database;
    EVIDENCE_BUCKET: R2Bucket;
    REPORT_COLLAB?: DurableObjectNamespace;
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
      // Peran kanonis master-rilis (staff_auditor/supervisor/manager/auditee_pic/admin).
      canonical_role?: string | null;
      // 1 = akun Mode Demo Portofolio (fiktif); scope datanya terpisah dari data asli.
      is_demo?: number;
    };
  };
};

async function tokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Middleware: wajib login. Verifikasi JWT di memori; baris user (termasuk
// session_version) diambil dari D1 untuk mutasi, dan dari Cache API per
// token (TTL 60 detik) hanya untuk request baca yang aman.
export async function auth(c: Context<Env>, next: Next) {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET.length < 32) {
    return c.json({ message: "Konfigurasi keamanan server belum lengkap" }, 503);
  }
  const header = c.req.header("Authorization");
  // Browser tidak dapat menyematkan header Authorization pada WebSocket;
  // khusus upgrade realtime laporan, token diterima dari query ?token=.
  // Pola jalurnya dibatasi ketat ke /api/laporan/:id/realtime.
  const isRealtimeWs = (c.req.header("Upgrade") ?? "").toLowerCase() === "websocket"
    && /^\/api\/laporan\/[^/]+\/realtime$/.test(c.req.path);
  const token = header?.startsWith("Bearer ")
    ? header.slice(7)
    : isRealtimeWs ? (c.req.query("token") ?? null) : null;
  if (!token) {
    return c.json({ message: "Silakan login" }, 401);
  }

  let payload: { id?: unknown; sv?: unknown };
  try {
    payload = (await verify(token, c.env.JWT_SECRET, "HS256")) as { id?: unknown; sv?: unknown };
  } catch {
    return c.json({ message: "Sesi tidak valid atau sudah berakhir" }, 401);
  }

  if (typeof payload.id !== "string" || !payload.id) {
    return c.json({ message: "Token tidak valid" }, 401);
  }
  if (typeof payload.sv !== "number" || !Number.isInteger(payload.sv)) {
    return c.json({ message: "Sesi berakhir. Silakan login kembali." }, 401);
  }

  type UserRow = Env["Variables"]["user"] & { session_version: number };
  const methodUpper = c.req.method.toUpperCase();
  const isSafeMethod = ["GET", "HEAD", "OPTIONS"].includes(methodUpper);
  // Epoch sesi: bila berubah (password/reset/deaktivasi), cache lama tidak dipakai.
  const epochKey = sessionEpochKey(payload.id);
  const cachedEpoch = isSafeMethod ? await cacheGetJson<number>(c, epochKey) : null;
  if (cachedEpoch !== null && cachedEpoch !== payload.sv) {
    return c.json({ message: "Sesi berakhir. Silakan login kembali." }, 401);
  }
  const sessionCacheKey = isSafeMethod && cachedEpoch !== null
    ? sessionRowKey(payload.id, cachedEpoch, await tokenHash(token))
    : null;
  const cachedRow = sessionCacheKey
    ? await cacheGetJson<UserRow>(c, sessionCacheKey)
    : null;
  let row: UserRow | null =
    cachedRow && cachedRow.id === payload.id && cachedRow.session_version === payload.sv ? cachedRow : null;

  if (!row) {
    row = await c.env.DB.prepare(
      "SELECT id, nama, email, role, departemen, jabatan, access_mode, job_level, canonical_role, is_demo, session_version FROM users WHERE id = ? AND is_active = 1"
    ).bind(payload.id).first<UserRow>();

    if (!row) {
      return c.json({ message: "Akun tidak aktif atau tidak ditemukan" }, 401);
    }
    if (row.session_version !== payload.sv) {
      return c.json({ message: "Sesi berakhir. Silakan login kembali." }, 401);
    }
    if (isSafeMethod) {
      await cachePutJson(c, epochKey, row.session_version, 60);
      await cachePutJson(c, sessionRowKey(payload.id, row.session_version, await tokenHash(token)), row, 60);
    }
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
    canonical_role: row.canonical_role ?? null,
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
