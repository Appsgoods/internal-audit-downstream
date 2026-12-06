import type { Context, Next } from "hono";
import { verifyToken } from "../lib/jwt";

export type Env = {
  Bindings: {
    DB: D1Database;
    EVIDENCE_BUCKET: R2Bucket;
    JWT_SECRET: string;
    BOOTSTRAP_ADMIN_EMAIL?: string;
    BOOTSTRAP_ADMIN_PASSWORD?: string;
    MICROSOFT_TENANT_ID?: string;
    MICROSOFT_CLIENT_ID?: string;
    MICROSOFT_CLIENT_SECRET?: string;
    PASSWORD_RESET_SENDER?: string;
    PUBLIC_APP_URL?: string;
  };
  Variables: {
    user: {
      id: string;
      nama: string;
      email: string;
      role: "Admin" | "Auditor" | "PIC";
      departemen?: string | null;
    };
  };
};

// Middleware: wajib login, lalu re-fetch user dari DB agar akun nonaktif langsung ditolak
export async function auth(c: Context<Env>, next: Next) {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ message: "Silakan login" }, 401);
  }

  let payload: { id: string; sessionVersion: number };
  try {
    payload = await verifyToken(header.slice(7), c.env.JWT_SECRET);
  } catch {
    return c.json({ message: "Sesi tidak valid atau sudah berakhir" }, 401);
  }

  const user = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, session_version FROM users WHERE id = ? AND is_active = 1 AND is_deleted = 0"
  ).bind(payload.id).first<Env["Variables"]["user"] & { session_version: number }>();

  if (!user || user.session_version !== payload.sessionVersion) {
    return c.json({ message: "Akun tidak aktif atau tidak ditemukan" }, 401);
  }

  c.set("user", user);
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
