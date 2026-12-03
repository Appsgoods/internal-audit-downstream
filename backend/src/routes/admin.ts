// Kelola user — hanya Admin
import { Hono } from 'hono';
import { eq, desc, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import bcrypt from 'bcryptjs';
import { users } from '../db/schema';
import { authMiddleware, requireRole, type JwtPayload } from '../middleware/auth';

const BCRYPT_ROUNDS = 10;

export const adminRoutes = new Hono<{ Bindings: any }>();
adminRoutes.use('*', authMiddleware, requireRole('Admin'));

adminRoutes.get('/users', async (c) => {
  const db = drizzle(c.env.DB);
  const page = Math.max(1, parseInt(c.req.query('page') || '1'));
  const limit = 20;
  const offset = (page - 1) * limit;
  const data = await db.select({
    id: users.id, nama: users.nama, email: users.email,
    role: users.role, departemen: users.departemen,
    is_active: users.is_active, created_at: users.created_at,
  }).from(users).orderBy(desc(users.created_at)).limit(limit).offset(offset);
  const countRes = await db.select({ n: sql<number>`COUNT(*)` }).from(users);
  const total = countRes[0]?.n || 0;
  return c.json({ data, pagination: { page, limit, total } });
});

adminRoutes.post('/users', async (c) => {
  const db = drizzle(c.env.DB);
  const body = await c.req.json();
  const { nama, email, password, role, departemen } = body;
  if (!nama || !email || !password || !role) {
    return c.json({ error: 'Nama, email, password, dan role wajib diisi' }, 400);
  }
  if (!['Admin', 'Auditor', 'PIC'].includes(role)) {
    return c.json({ error: 'Role tidak valid' }, 400);
  }
  if (password.length < 8) {
    return c.json({ error: 'Password minimal 8 karakter' }, 400);
  }
  const existing = await db.select({ id: users.id }).from(users)
    .where(eq(users.email, email.toLowerCase())).limit(1);
  if (existing.length) return c.json({ error: 'Email sudah terdaftar' }, 400);

  const id = crypto.randomUUID();
  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  await db.insert(users).values({
    id, nama, email: email.toLowerCase(), password_hash: hash,
    role, departemen: departemen || null, is_active: 1,
  });
  return c.json({ ok: true, id });
});

adminRoutes.patch('/users/:id', async (c) => {
  const db = drizzle(c.env.DB);
  const user = c.get('user') as JwtPayload;
  const id = c.req.param('id');
  const body = await c.req.json();
  if (id === user.sub && body.is_active === 0) {
    return c.json({ error: 'Tidak bisa menonaktifkan akun sendiri' }, 400);
  }
  const updates: any = {};
  if (typeof body.is_active === 'number') updates.is_active = body.is_active;
  if (body.nama) updates.nama = body.nama;
  if (body.role && ['Admin', 'Auditor', 'PIC'].includes(body.role)) updates.role = body.role;
  if (body.departemen !== undefined) updates.departemen = body.departemen;
  if (body.password) {
    if (body.password.length < 8) return c.json({ error: 'Password minimal 8 karakter' }, 400);
    updates.password_hash = bcrypt.hashSync(body.password, BCRYPT_ROUNDS);
  }
  if (Object.keys(updates).length === 0) return c.json({ error: 'Tidak ada perubahan' }, 400);
  await db.update(users).set(updates).where(eq(users.id, id));
  return c.json({ ok: true });
});
