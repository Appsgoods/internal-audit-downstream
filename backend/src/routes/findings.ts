// Route temuan + action plan — filter akses PIC di backend
import { Hono } from 'hono';
import { eq, and, or, like, desc, sql, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { findings, actionPlans, users } from '../db/schema';
import { authMiddleware, type JwtPayload } from '../middleware/auth';

export const findingRoutes = new Hono<{ Bindings: any }>();
findingRoutes.use('*', authMiddleware);

async function generateNomor(db: any): Promise<string> {
  const result = await db.select({
    max: sql<number>`COALESCE(MAX(CAST(SUBSTR(${findings.nomor}, 5) AS INTEGER)), 0)`,
  }).from(findings);
  const next = (result[0]?.max || 0) + 1;
  return `TMP-${String(next).padStart(3, '0')}`;
}

findingRoutes.get('/', async (c) => {
  const db = drizzle(c.env.DB);
  const user = c.get('user') as JwtPayload;
  const page = Math.max(1, parseInt(c.req.query('page') || '1'));
  const limit = Math.min(20, Math.max(1, parseInt(c.req.query('limit') || '20')));
  const offset = (page - 1) * limit;
  const search = c.req.query('search') || '';
  const status = c.req.query('status') || '';
  const prioritas = c.req.query('prioritas') || '';
  const picFilter = c.req.query('pic_id') || '';

  let findingIdsForPic: string[] = [];
  if (user.role === 'PIC') {
    const rows = await db.select({ fid: actionPlans.finding_id })
      .from(actionPlans).where(eq(actionPlans.pic_id, user.sub));
    findingIdsForPic = [...new Set(rows.map((r: any) => r.fid))] as string[];
    if (findingIdsForPic.length === 0) {
      return c.json({ data: [], pagination: { page, limit, total: 0, totalPages: 0 } });
    }
  }

  const conditions: any[] = [];
  if (user.role === 'PIC') conditions.push(inArray(findings.id, findingIdsForPic));
  if (search) conditions.push(or(like(findings.judul, `%${search}%`), like(findings.nomor, `%${search}%`)));
  if (status) conditions.push(eq(findings.status, status));
  if (prioritas) conditions.push(eq(findings.prioritas, prioritas));

  if (picFilter && user.role !== 'PIC') {
    const rows = await db.select({ fid: actionPlans.finding_id })
      .from(actionPlans).where(eq(actionPlans.pic_id, picFilter));
    const ids = [...new Set(rows.map((r: any) => r.fid))] as string[];
    if (ids.length === 0) {
      return c.json({ data: [], pagination: { page, limit, total: 0, totalPages: 0 } });
    }
    conditions.push(inArray(findings.id, ids));
  }

  const whereClause = conditions.length ? and(...conditions) : undefined;

  const totalResult = await db.select({ n: sql<number>`COUNT(*)` })
    .from(findings).where(whereClause);
  const total = totalResult[0]?.n || 0;

  const data = await db.select({
    id: findings.id, nomor: findings.nomor, judul: findings.judul,
    prioritas: findings.prioritas, status: findings.status,
    created_at: findings.created_at,
  }).from(findings).where(whereClause)
    .orderBy(desc(findings.created_at))
    .limit(limit).offset(offset);

  const ids = data.map((d: any) => d.id);
  let picMap: Record<string, { id: string; nama: string; target: string }[]> = {};
  if (ids.length) {
    const aps = await db.select({
      finding_id: actionPlans.finding_id,
      pic_id: actionPlans.pic_id,
      target: actionPlans.target_tanggal,
      nama: users.nama,
    }).from(actionPlans)
      .leftJoin(users, eq(users.id, actionPlans.pic_id))
      .where(inArray(actionPlans.finding_id, ids));
    for (const ap of aps) {
      if (!picMap[ap.finding_id]) picMap[ap.finding_id] = [];
      picMap[ap.finding_id].push({ id: ap.pic_id, nama: ap.nama || '-', target: ap.target });
    }
  }

  const enriched = data.map((d: any) => ({ ...d, pic_list: picMap[d.id] || [] }));

  return c.json({
    data: enriched,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

findingRoutes.get('/meta/pics', async (c) => {
  const db = drizzle(c.env.DB);
  const list = await db.select({ id: users.id, nama: users.nama })
    .from(users).where(and(eq(users.role, 'PIC'), eq(users.is_active, 1)));
  return c.json({ data: list });
});

findingRoutes.get('/:id', async (c) => {
  const db = drizzle(c.env.DB);
  const user = c.get('user') as JwtPayload;
  const id = c.req.param('id');

  const [finding] = await db.select().from(findings).where(eq(findings.id, id)).limit(1);
  if (!finding) return c.json({ error: 'Temuan tidak ditemukan' }, 404);

  // PIC hanya boleh lihat temuan miliknya — filter WAJIB di backend
  if (user.role === 'PIC') {
    const ap = await db.select({ id: actionPlans.id }).from(actionPlans)
      .where(and(eq(actionPlans.finding_id, id), eq(actionPlans.pic_id, user.sub))).limit(1);
    if (ap.length === 0) return c.json({ error: 'Akses ditolak' }, 403);
  }

  const aps = await db.select({
    id: actionPlans.id, tindakan: actionPlans.tindakan, jenis: actionPlans.jenis,
    pic_id: actionPlans.pic_id, pic_nama: users.nama, target_tanggal: actionPlans.target_tanggal,
    status: actionPlans.status,
  }).from(actionPlans)
    .leftJoin(users, eq(users.id, actionPlans.pic_id))
    .where(eq(actionPlans.finding_id, id));

  const [creator] = await db.select({ nama: users.nama }).from(users)
    .where(eq(users.id, finding.created_by)).limit(1);

  return c.json({ finding: { ...finding, creator_nama: creator?.nama || '-' }, action_plans: aps });
});

findingRoutes.post('/', async (c) => {
  const db = drizzle(c.env.DB);
  const user = c.get('user') as JwtPayload;
  if (!['Admin', 'Auditor'].includes(user.role)) {
    return c.json({ error: 'Akses ditolak' }, 403);
  }

  const body = await c.req.json();
  const { judul, deskripsi, pic_id, target_tanggal, prioritas } = body;
  if (!judul || !deskripsi || !pic_id || !target_tanggal) {
    return c.json({ error: 'Judul, deskripsi, PIC, dan target tanggal wajib diisi' }, 400);
  }

  const [pic] = await db.select().from(users).where(eq(users.id, pic_id)).limit(1);
  if (!pic || pic.role !== 'PIC' || !pic.is_active) {
    return c.json({ error: 'PIC tidak valid atau tidak aktif' }, 400);
  }

  const findingId = crypto.randomUUID();
  const actionPlanId = crypto.randomUUID();
  const nomor = await generateNomor(db);

  await db.insert(findings).values({
    id: findingId, nomor, judul, deskripsi,
    faktor_penyebab: body.faktor_penyebab || null,
    indikasi_risiko: body.indikasi_risiko || null,
    rekomendasi: body.rekomendasi || null,
    prioritas: prioritas || 'Sedang', status: 'Open',
    created_by: user.sub,
  });

  await db.insert(actionPlans).values({
    id: actionPlanId, finding_id: findingId,
    tindakan: body.tindakan || `Tindak lanjut: ${judul}`,
    jenis: body.jenis || 'Korektif',
    pic_id, target_tanggal, status: 'Belum Jalan',
  });

  return c.json({ ok: true, id: findingId, nomor });
});
