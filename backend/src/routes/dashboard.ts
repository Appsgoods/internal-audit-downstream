// Dashboard Admin/Auditor vs PIC — filter PIC di backend
import { Hono } from 'hono';
import { eq, sql, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { findings, actionPlans } from '../db/schema';
import { authMiddleware, type JwtPayload } from '../middleware/auth';

export const dashboardRoutes = new Hono<{ Bindings: any }>();
dashboardRoutes.use('*', authMiddleware);

dashboardRoutes.get('/', async (c) => {
  const db = drizzle(c.env.DB);
  const user = c.get('user') as JwtPayload;

  let scopedFindingIds: string[] | null = null;
  if (user.role === 'PIC') {
    const rows = await db.select({ fid: actionPlans.finding_id }).from(actionPlans)
      .where(eq(actionPlans.pic_id, user.sub));
    scopedFindingIds = [...new Set(rows.map((r: any) => r.fid))] as string[];
  }

  let counts: { status: string; n: number }[] = [];
  if (scopedFindingIds && scopedFindingIds.length > 0) {
    counts = await db.select({ status: findings.status, n: sql<number>`COUNT(*)` })
      .from(findings).where(inArray(findings.id, scopedFindingIds)).groupBy(findings.status);
  } else if (!scopedFindingIds) {
    counts = await db.select({ status: findings.status, n: sql<number>`COUNT(*)` })
      .from(findings).groupBy(findings.status);
  }

  const get = (s: string) => counts.find((cc: any) => cc.status === s)?.n || 0;
  const total = counts.reduce((a: number, b: any) => a + b.n, 0);

  return c.json({
    role: user.role,
    total,
    open: get('Open'),
    in_progress: get('In Progress'),
    menunggu_verifikasi: get('Menunggu Verifikasi'),
    perlu_perbaikan: get('Perlu Perbaikan'),
    closed: get('Closed'),
  });
});
