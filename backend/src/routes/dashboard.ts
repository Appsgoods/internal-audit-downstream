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
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find((item) => item.type === type)?.value || "";
  const today = `${part("year")}-${part("month")}-${part("day")}`;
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

  // 5. Recent
  const recentRows = await runQuery(
    c.env.DB,
    `SELECT f.id, f.nomor, f.judul, f.prioritas, f.status, f.created_at
     FROM findings f WHERE f.archived_at IS NULL ${scopeFinding}
     ORDER BY f.created_at DESC LIMIT 5`,
    bindFinding
  ).all();

  // 6. Snapshot cut-off bulanan yang sudah dikunci oleh scheduled worker.
  const monthlyRows = await runQuery(
    c.env.DB,
    `SELECT mc.period AS bulan,
            COUNT(mci.action_plan_id) AS total,
            COALESCE(SUM(CASE WHEN mci.followup_flag = 'Sudah' THEN 1 ELSE 0 END), 0) AS followed_up,
            COALESCE(SUM(CASE WHEN mci.followup_flag = 'Belum' THEN 1 ELSE 0 END), 0) AS not_followed_up,
            COALESCE(SUM(CASE WHEN mci.is_on_progress = 1 THEN 1 ELSE 0 END), 0) AS on_progress,
            COALESCE(SUM(CASE WHEN mci.status_at_cutoff = 'Terverifikasi' THEN 1 ELSE 0 END), 0) AS verified
     FROM monthly_cutoffs mc
     LEFT JOIN monthly_cutoff_items mci ON mci.monthly_cutoff_id = mc.id ${isPIC ? "AND mci.pic_id = ?" : ""}
     WHERE mc.generation_status = 'Selesai'
     GROUP BY mc.period
     ORDER BY mc.period DESC LIMIT 6`,
    isPIC ? [user.id] : []
  ).all<{ bulan: string; total: number; followed_up: number; not_followed_up: number; on_progress: number; verified: number }>();

  // 7. Aging action plan aktif
  const agingRow = await runQuery(
    c.env.DB,
    `SELECT
       COALESCE(SUM(CASE WHEN ap.target_tanggal < ? THEN 1 ELSE 0 END), 0) AS overdue,
       COALESCE(SUM(CASE WHEN ap.target_tanggal >= ? AND ap.target_tanggal <= date(?, '+7 day') THEN 1 ELSE 0 END), 0) AS due_soon,
       COALESCE(SUM(CASE WHEN ap.target_tanggal > date(?, '+7 day') THEN 1 ELSE 0 END), 0) AS on_track
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL AND ap.status != 'Terverifikasi' ${scopePlan}`,
    [today, today, today, today, ...bindPlan]
  ).first<{ overdue: number; due_soon: number; on_track: number }>();

  // 8. Matriks risiko (likelihood x impact)
  const riskRows = await runQuery(
    c.env.DB,
    `SELECT f.likelihood, f.impact, COUNT(*) AS n
     FROM findings f
     WHERE f.archived_at IS NULL AND f.likelihood IS NOT NULL AND f.impact IS NOT NULL ${scopeFinding}
     GROUP BY f.likelihood, f.impact`,
    bindFinding
  ).all<{ likelihood: number; impact: number; n: number }>();

  // 9. Worklist prioritas (PIC hanya melihat miliknya)
  const worklistRows = await runQuery(
    c.env.DB,
    `SELECT ap.id, ap.finding_id, f.judul, f.prioritas, ap.tindakan, ap.status, ap.target_tanggal,
            CAST(julianday(?) - julianday(ap.target_tanggal) AS INTEGER) AS days_overdue
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.archived_at IS NULL AND f.archived_at IS NULL AND ap.status != 'Terverifikasi' ${scopePlan}
     ORDER BY (ap.target_tanggal < ?) DESC, ap.target_tanggal ASC LIMIT 10`,
    [today, ...bindPlan, today]
  ).all();

  return c.json({
    role: user.role,
    total_findings: totalFindings,
    closed_count: closed,
    progress_percent: progressPercent,
    overdue_count: overdueRow?.n ?? 0,
    findings,
    prioritas,
    action_plans,
    recent: recentRows.results ?? [],
    monthly_cutoff: monthlyRows.results ?? [],
    aging: {
      overdue: agingRow?.overdue ?? 0,
      due_soon: agingRow?.due_soon ?? 0,
      on_track: agingRow?.on_track ?? 0,
    },
    risk_matrix: riskRows.results ?? [],
    worklist: worklistRows.results ?? [],
  });
});

export default app;
