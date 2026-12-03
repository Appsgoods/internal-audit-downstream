// Entry point Hono Worker
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { authRoutes } from './routes/auth';
import { findingRoutes } from './routes/findings';
import { adminRoutes } from './routes/admin';
import { dashboardRoutes } from './routes/dashboard';

type Env = {
  DB: D1Database;
  EVIDENCE_BUCKET: R2Bucket;
  JWT_SECRET: string;
  CORS_ORIGIN: string;
};

const app = new Hono<{ Bindings: Env }>();

// CORS dinamis sesuai env
app.use('/*', async (c, next) => {
  const corsMiddleware = cors({
    origin: c.env.CORS_ORIGIN || '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  });
  return corsMiddleware(c, next);
});

// Health check
app.get('/api/health', (c) => c.json({ ok: true, app: 'IA-DS' }));

app.route('/api/auth', authRoutes);
app.route('/api/findings', findingRoutes);
app.route('/api/dashboard', dashboardRoutes);
app.route('/api/admin', adminRoutes);

export default app;
