import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

app.get("/", async (c) => {
  const user = c.get("user");
  const isPIC = user.role === "PIC";

  const scopeFinding = isPIC
    ? "AND EXISTS (SELECT 1 FROM action_plans ap WHERE ap.finding_id = f.id AND ap.pic_id = ? AND ap.archived_at IS NULL)"
    : "";
  const bindFinding: unknown[] = isPIC ? [user.id] : [];

  const scopePlan = isPIC ? "AND ap.pic_id = ?" : "";
  const bindPlan: unknown[] = isPIC ? [user.id] : [];

  // 1. Status Temuan
  const statusRows = await runQuery(
    c.env.DB,
    `SELECT f.status, COUNT(*) AS n FROM findings f WHERE f.archived_at IS NULL ${scopeFinding} GROUP BY f.status`,
    bindFinding
  ).all<{ status: string; n: number }>();
  const findings: Record<string, number> = {
    Open: 0, "In Progress": 0, "Menunggu Verifikasi": 0, "Perlu Perbaikan": 0, Closed: 0,
  };
  for (const r of statusRows.results ?? []) findings[r.status] = r.n;
  const totalFindings = Object.values(findings).reduce((s, n) => s + n, 0);
  const closed = findings.Closed || 0;
  const progressPercent = totalFindings > 0 ? Math.round((closed / totalFindings) * 100) : 0;

  // 2. Prioritas
  const prioRows = await runQuery(
    c.env.DB,
    `SELECT f.prioritas, COUNT(*) AS n FROM findings f WHERE f.archived_at IS NULL ${scopeFinding} GROUP BY f.prioritas`,
    bindFinding
  ).all<{ prioritas: string; n: number }>();
  const prioritas: Record<string, number> = { Tinggi: 0, Sedang: 0, Rendah: 0 };
  for (const r of prioRows.results ?? []) prioritas[r.prioritas] = r.n;

  // 3. Action Plan
const planRows = await runQuery(
    c.env.DB,
    `SELECT ap.status, COUNT(*) AS n 
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL ${scopePlan} 
     GROUP BY ap.status`,
    bindPlan
  ).all<{ status: string; n: number }>();
  const action_plans: Record<string, number> = {
    "Belum Jalan": 0, Jalan: 0, Selesai: 0, Terverifikasi: 0, "Perlu Perbaikan": 0,
  };
  for (const r of planRows.results ?? []) action_plans[r.status] = r.n;

  // 4. Overdue
  const today = new Date().toISOString().slice(0, 10);
  const overdueRow = await runQuery(
    c.env.DB,
    `SELECT COUNT(*) AS n 
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL 
       AND ap.status != 'Terverifikasi'
       AND ap.target_tanggal < ? ${scopePlan}`,
    [today, ...bindPlan]
  ).first<{ n: number }>();

  const highPriorityOverdueRow = await runQuery(
    c.env.DB,
    `SELECT COUNT(*) AS n
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL
       AND ap.status != 'Terverifikasi' AND f.prioritas = 'Tinggi'
       AND ap.target_tanggal < ? ${scopePlan}`,
    [today, ...bindPlan]
  ).first<{ n: number }>();

  const verificationQueue = await runQuery(
    c.env.DB,
    `SELECT ap.id AS action_plan_id, f.id AS finding_id, f.nomor, f.judul,
            f.prioritas, ap.tindakan, ap.target_tanggal,
            COALESCE(ap.updated_at, ap.created_at) AS submitted_at,
            CAST(julianday('now') - julianday(COALESCE(ap.updated_at, ap.created_at)) AS INTEGER) AS days_waiting,
            u.nama AS pic_nama
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     JOIN users u ON u.id = ap.pic_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL AND ap.status = 'Selesai' ${scopePlan}
     ORDER BY COALESCE(ap.updated_at, ap.created_at) ASC LIMIT 10`,
    bindPlan
  ).all();

  // 5. Recent
  const recentRows = await runQuery(
    c.env.DB,
    `SELECT f.id, f.nomor, f.judul, f.prioritas, f.status, f.created_at
     FROM findings f WHERE f.archived_at IS NULL ${scopeFinding}
     ORDER BY f.created_at DESC LIMIT 5`,
    bindFinding
  ).all();

  // 6. MONTHLY CUT-OFF (Rekap Closed vs Total per Bulan)
  const monthlyRows = await runQuery(
    c.env.DB,
    `SELECT SUBSTR(f.created_at, 1, 7) as bulan,
            COUNT(*) as total,
            SUM(CASE WHEN f.status = 'Closed' THEN 1 ELSE 0 END) as closed
     FROM findings f
     WHERE f.archived_at IS NULL ${scopeFinding}
     GROUP BY SUBSTR(f.created_at, 1, 7)
     ORDER BY bulan DESC LIMIT 6`,
    bindFinding
  ).all<{ bulan: string; total: number; closed: number }>();

  const cutoffRows = isPIC
    ? await c.env.DB.prepare(
        `SELECT mc.period,
                COUNT(mci.action_plan_id) AS total_action_plans,
                SUM(CASE WHEN mci.followup_flag = 'Follow-up' THEN 1 ELSE 0 END) AS followed_up_count,
                SUM(CASE WHEN mci.followup_flag = 'Tidak ada follow-up' THEN 1 ELSE 0 END) AS not_followed_up_count,
                SUM(CASE WHEN mci.is_on_progress = 1 THEN 1 ELSE 0 END) AS on_progress_count,
                SUM(CASE WHEN mci.verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified_in_period_count,
                COUNT(DISTINCT mci.finding_id) AS total_findings
         FROM monthly_cutoffs mc
         LEFT JOIN monthly_cutoff_items mci ON mci.monthly_cutoff_id = mc.id AND mci.pic_id = ?
         WHERE mc.generation_status = 'Final'
         GROUP BY mc.id ORDER BY mc.period DESC LIMIT 6`
      ).bind(user.id).all()
    : await c.env.DB.prepare(
        `SELECT period, total_action_plans, followed_up_count, not_followed_up_count,
                on_progress_count, verified_in_period_count, total_findings
         FROM monthly_cutoffs WHERE generation_status = 'Final'
         ORDER BY period DESC LIMIT 6`
      ).all();

  return c.json({
    role: user.role,
    total_findings: totalFindings,
    closed_count: closed,
    progress_percent: progressPercent,
    overdue_count: overdueRow?.n ?? 0,
    high_priority_overdue_count: highPriorityOverdueRow?.n ?? 0,
    verification_queue: verificationQueue.results ?? [],
    findings,
    prioritas,
    action_plans,
    recent: recentRows.results ?? [],
    monthly_findings: monthlyRows.results ?? [],
    monthly_cutoffs: cutoffRows.results ?? [],
  });
});

export default app;
