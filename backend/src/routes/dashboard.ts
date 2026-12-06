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
  });
});

export default app;
