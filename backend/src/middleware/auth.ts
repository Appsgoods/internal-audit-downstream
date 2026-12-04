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
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return c.json({ error: 'BUKTI: Header Authorization tidak dikirim oleh Frontend' }, 401);
  }
  
  const token = authHeader.slice(7);
  try {
    const payload = await verify(token, "KunciRahasiaAuditCbu2026!", 'HS256') as unknown as JwtPayload;
    c.set('user', payload);
    await next();
  } catch (e: any) {
    return c.json({ error: 'BUKTI: Gagal Verifikasi - ' + e.message }, 401);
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
