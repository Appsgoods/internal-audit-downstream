// Route autentikasi: setup admin pertama, login, cek sesi
import { Hono } from 'hono';
import { sign } from 'hono/jwt';
import bcrypt from 'bcryptjs';
import { eq, and, gte, desc } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { users, loginAttempts } from '../db/schema';
import { authMiddleware } from '../middleware/auth';

const BCRYPT_ROUNDS = 8;      // Turunkan ke 8 bila CPU limit di free tier
const JWT_EXP_SECONDS = 8 * 3600;
const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 5;

export const authRoutes = new Hono<{ Bindings: any }>();

authRoutes.get('/setup-status', async (c) => {
  const db = drizzle(c.env.DB);
  const count = await db.select({ n: users.id }).from(users).limit(1);
  return c.json({ needsSetup: count.length === 0 });
});

authRoutes.post('/setup', async (c) => {
  const db = drizzle(c.env.DB);
  const existing = await db.select({ n: users.id }).from(users).limit(1);
  if (existing.length > 0) {
    return c.json({ error: 'Setup sudah pernah dilakukan' }, 400);
  }
  const body = await c.req.json();
  const { nama, email, password } = body;
  if (!nama || !email || !password) {
    return c.json({ error: 'Nama, email, dan password wajib diisi' }, 400);
  }
  if (password.length < 8) {
    return c.json({ error: 'Password minimal 8 karakter' }, 400);
  }
  const id = crypto.randomUUID();
  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  await db.insert(users).values({
    id, nama, email: email.toLowerCase(), password_hash: hash,
    role: 'Admin', is_active: 1,
  });
  return c.json({ ok: true, id });
});

authRoutes.post('/login', async (c) => {
  const db = drizzle(c.env.DB);
  const body = await c.req.json().catch(() => ({}));
  const { email, password } = body || {};
  if (!email || !password) {
    return c.json({ error: 'Email dan password wajib diisi' }, 400);
  }
  const emailLower = email.toLowerCase();

  const fiveMinAgo = new Date(Date.now() - LOCK_MINUTES * 60 * 1000).toISOString();
  const recentAttempts = await db.select().from(loginAttempts)
    .where(and(eq(loginAttempts.email, emailLower), gte(loginAttempts.attempted_at, fiveMinAgo)))
    .orderBy(desc(loginAttempts.attempted_at));

  if (recentAttempts.length >= MAX_ATTEMPTS) {
    return c.json({ error: 'Terlalu banyak percobaan. Coba lagi 5 menit.' }, 429);
  }

  const [user] = await db.select().from(users).where(eq(users.email, emailLower)).limit(1);
  const isValid = user && user.is_active && bcrypt.compareSync(password, user.password_hash);

  if (!isValid) {
    await db.insert(loginAttempts).values({
      id: crypto.randomUUID(), email: emailLower,
    });
    return c.json({ error: 'Email atau password salah' }, 401);
  }

  const now = Math.floor(Date.now() / 1000);
  const token = await sign({
    sub: user.id, email: user.email, role: user.role, nama: user.nama,
    exp: now + JWT_EXP_SECONDS,
  }, c.env.JWT_SECRET || "CBU-IA-DS-2026-x9k2p7m4n1q8w3e5r6t0y7u2");

  return c.json({
    token,
    user: { id: user.id, nama: user.nama, email: user.email, role: user.role, departemen: user.departemen },
  });
});

authRoutes.get('/me', authMiddleware, async (c) => {
  const u = c.get('user');
  return c.json({ user: u });
});
