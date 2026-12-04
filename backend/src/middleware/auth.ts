// Middleware JWT + pengecekan role
import { verify } from 'hono/jwt';
import type { Context, Next } from 'hono';

export type JwtPayload = {
  sub: string;
  email: string;
  role: 'Admin' | 'Auditor' | 'PIC';
  nama: string;
};

export async function authMiddleware(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'Tidak terautentikasi' }, 401);
  }
  const token = authHeader.slice(7);
  try {
    const payload = await verify(token, c.env.JWT_SECRET || "CBU-IA-DS-2026-x9k2p7m4n1q8w3e5r6t0y7u2") as unknown as JwtPayload;
    await next();
  } catch {
    return c.json({ error: 'Sesi tidak valid atau sudah kadaluarsa' }, 401);
  }
}

export function requireRole(...roles: string[]) {
  return async (c: Context, next: Next) => {
    const user = c.get('user') as JwtPayload | undefined;
    if (!user || !roles.includes(user.role)) {
      return c.json({ error: 'Akses ditolak' }, 403);
    }
    await next();
  };
}
