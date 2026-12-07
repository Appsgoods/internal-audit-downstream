import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { isValidDate } from "../lib/validation";

const app = new Hono<Env>();

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

const findingStatuses = [
  "Open",
  "In Progress",
  "Menunggu Verifikasi",
  "Perlu Perbaikan",
  "Closed",
  "Riwayat Tidak Lengkap",
] as const;

app.get("/cutoff", async (c) => {
  const user = c.get("user");
  const date = c.req.query("date") || "";
  const requestedPage = Number(c.req.query("page") || 1);
  const status = c.req.query("status") || "";
  if (!isValidDate(date)) return c.json({ message: "Tanggal cut-off tidak valid" }, 400);
  if (date > new Date().toISOString().slice(0, 10)) {
    return c.json({ message: "Tanggal cut-off tidak boleh di masa depan" }, 400);
  }
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }
  if (status && !findingStatuses.includes(status as typeof findingStatuses[number])) {
    return c.json({ message: "Filter status tidak valid" }, 400);
  }

  const cutoffAt = `${date}T23:59:59.999Z`;
  const isPIC = user.role === "PIC";
  const findingScope = isPIC
    ? `AND EXISTS (
         SELECT 1 FROM action_plans scope_ap
         WHERE scope_ap.finding_id = f.id AND scope_ap.pic_id = ?
           AND scope_ap.created_at <= ?
           AND (scope_ap.archived_at IS NULL OR scope_ap.archived_at > ?)
       )`
    : "";
  const planScope = isPIC ? "AND ap.pic_id = ?" : "";
  const historicalFindingsSql = `
    WITH eligible_findings AS (
      SELECT f.id, f.judul, f.nama_pt, f.tipe_risiko, f.prioritas, f.created_at
      FROM findings f
      WHERE f.created_at <= ?
        AND (f.archived_at IS NULL OR f.archived_at > ?)
        ${findingScope}
    ),
    eligible_plans AS (
      SELECT ap.id, ap.finding_id, ap.status AS current_status
      FROM action_plans ap
      JOIN eligible_findings f ON f.id = ap.finding_id
      WHERE ap.created_at <= ?
        AND (ap.archived_at IS NULL OR ap.archived_at > ?)
        ${planScope}
    ),
    plan_statuses AS (
      SELECT ap.id, ap.finding_id,
        COALESCE(
          (SELECT json_extract(apa.detail, '$.to')
           FROM action_plan_activities apa
           WHERE apa.action_plan_id = ap.id AND apa.activity_type = 'STATUS_CHANGE'
             AND apa.created_at <= ?
           ORDER BY apa.created_at DESC, apa.rowid DESC LIMIT 1),
          (SELECT json_extract(apa.detail, '$.status')
           FROM action_plan_activities apa
           WHERE apa.action_plan_id = ap.id AND apa.activity_type = 'CREATED'
             AND apa.created_at <= ?
           ORDER BY apa.created_at ASC, apa.rowid ASC LIMIT 1),
          (SELECT json_extract(apa.detail, '$.from')
           FROM action_plan_activities apa
           WHERE apa.action_plan_id = ap.id AND apa.activity_type = 'STATUS_CHANGE'
             AND apa.created_at > ?
           ORDER BY apa.created_at ASC, apa.rowid ASC LIMIT 1),
          CASE WHEN ap.current_status = 'Belum Jalan'
            THEN 'Belum Jalan' ELSE 'Riwayat Tidak Lengkap' END
        ) AS status_at_cutoff
      FROM eligible_plans ap
    ),
    finding_rollup AS (
      SELECT f.id, f.judul, f.nama_pt, f.tipe_risiko, f.prioritas, f.created_at,
             COUNT(ps.id) AS total_plans,
             SUM(CASE WHEN ps.status_at_cutoff = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
             SUM(CASE WHEN ps.status_at_cutoff = 'Perlu Perbaikan' THEN 1 ELSE 0 END) AS needs_repair,
             SUM(CASE WHEN ps.status_at_cutoff = 'Jalan' THEN 1 ELSE 0 END) AS in_progress,
             SUM(CASE WHEN ps.status_at_cutoff = 'Belum Jalan' THEN 1 ELSE 0 END) AS not_started,
             SUM(CASE WHEN ps.status_at_cutoff = 'Selesai' THEN 1 ELSE 0 END) AS waiting,
             SUM(CASE WHEN ps.status_at_cutoff = 'Riwayat Tidak Lengkap' THEN 1 ELSE 0 END) AS unknown
      FROM eligible_findings f
      LEFT JOIN plan_statuses ps ON ps.finding_id = f.id
      GROUP BY f.id
    ),
    finding_states AS (
      SELECT *,
        CASE
          WHEN unknown > 0 THEN 'Riwayat Tidak Lengkap'
          WHEN total_plans = 0 THEN 'Open'
          WHEN verified = total_plans THEN 'Closed'
          WHEN needs_repair > 0 THEN 'Perlu Perbaikan'
          WHEN in_progress > 0 OR (not_started > 0 AND not_started < total_plans) THEN 'In Progress'
          WHEN not_started = total_plans THEN 'Open'
          WHEN waiting > 0 THEN 'Menunggu Verifikasi'
          ELSE 'Open'
        END AS historical_status
      FROM finding_rollup
    )
  `;
  const commonBinds: unknown[] = [
    cutoffAt,
    cutoffAt,
    ...(isPIC ? [user.id, cutoffAt, cutoffAt] : []),
    cutoffAt,
    cutoffAt,
    ...(isPIC ? [user.id] : []),
    cutoffAt,
    cutoffAt,
    cutoffAt,
  ];
  const statusSql = status ? "WHERE historical_status = ?" : "";
  const statusBinds = status ? [status] : [];
  const countsRows = await c.env.DB.prepare(
    `${historicalFindingsSql}
     SELECT historical_status, COUNT(*) AS n
     FROM finding_states
     GROUP BY historical_status`
  ).bind(...commonBinds).all<{ historical_status: string; n: number }>();
  const counts: Record<string, number> = Object.fromEntries(findingStatuses.map((item) => [item, 0]));
  for (const row of countsRows.results ?? []) counts[row.historical_status] = row.n;

  const totalRow = await c.env.DB.prepare(
    `${historicalFindingsSql}
     SELECT COUNT(*) AS n FROM finding_states ${statusSql}`
  ).bind(...commonBinds, ...statusBinds).first<{ n: number }>();
  const total = totalRow?.n ?? 0;
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const rows = await c.env.DB.prepare(
    `${historicalFindingsSql}
     SELECT id, judul, nama_pt, tipe_risiko, prioritas, historical_status, created_at
     FROM finding_states ${statusSql}
     ORDER BY CASE historical_status
       WHEN 'Riwayat Tidak Lengkap' THEN 0
       WHEN 'Perlu Perbaikan' THEN 1
       WHEN 'In Progress' THEN 2
       WHEN 'Menunggu Verifikasi' THEN 3
       WHEN 'Open' THEN 4
       WHEN 'Closed' THEN 5
       ELSE 6 END, created_at DESC
     LIMIT ? OFFSET ?`
  ).bind(...commonBinds, ...statusBinds, pageSize, (page - 1) * pageSize).all();

  return c.json({
    data: rows.results ?? [],
    date,
    counts,
    selected_status: status || null,
    page,
    total,
    total_pages: totalPages,
    page_size: pageSize,
  });
});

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

  const riskTypeRows = await runQuery(
    c.env.DB,
    `SELECT COALESCE(NULLIF(TRIM(f.tipe_risiko), ''), 'Belum ditentukan') AS tipe_risiko,
            COUNT(*) AS n
     FROM findings f
     WHERE f.archived_at IS NULL ${scopeFinding}
     GROUP BY COALESCE(NULLIF(TRIM(f.tipe_risiko), ''), 'Belum ditentukan')
     ORDER BY n DESC, tipe_risiko`,
    bindFinding
  ).all<{ tipe_risiko: string; n: number }>();
  const risk_types: Record<string, number> = {};
  for (const row of riskTypeRows.results ?? []) risk_types[row.tipe_risiko] = row.n;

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
    `SELECT ap.id AS action_plan_id, f.id AS finding_id, f.judul,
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
    `SELECT f.id, f.judul, f.prioritas, f.status, f.created_at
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
                COUNT(DISTINCT mci.finding_id) AS total_findings,
                COUNT(DISTINCT CASE
                  WHEN f.created_at >= mc.period_start AND f.created_at <= mc.period_end
                  THEN mci.finding_id END) AS findings_added_count,
                COUNT(DISTINCT CASE
                  WHEN mci.finding_id IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM monthly_cutoff_items own
                      WHERE own.monthly_cutoff_id = mc.id AND own.pic_id = ?
                        AND own.finding_id = mci.finding_id
                        AND own.status_at_cutoff != 'Terverifikasi'
                    )
                  THEN mci.finding_id END) AS findings_closed_count,
                COUNT(DISTINCT mci.finding_id) - COUNT(DISTINCT CASE
                  WHEN mci.finding_id IS NOT NULL
                    AND NOT EXISTS (
                      SELECT 1 FROM monthly_cutoff_items own
                      WHERE own.monthly_cutoff_id = mc.id AND own.pic_id = ?
                        AND own.finding_id = mci.finding_id
                        AND own.status_at_cutoff != 'Terverifikasi'
                    )
                  THEN mci.finding_id END) AS findings_open_count
         FROM monthly_cutoffs mc
         LEFT JOIN monthly_cutoff_items mci ON mci.monthly_cutoff_id = mc.id AND mci.pic_id = ?
         LEFT JOIN findings f ON f.id = mci.finding_id
         WHERE mc.generation_status = 'Final'
         GROUP BY mc.id ORDER BY mc.period DESC LIMIT 6`
      ).bind(user.id, user.id, user.id).all()
    : await c.env.DB.prepare(
        `SELECT period, total_action_plans, followed_up_count, not_followed_up_count,
                on_progress_count, verified_in_period_count, total_findings,
                findings_added_count, findings_closed_count, findings_open_count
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
    risk_types,
    action_plans,
    recent: recentRows.results ?? [],
    monthly_findings: monthlyRows.results ?? [],
    monthly_cutoffs: cutoffRows.results ?? [],
  });
});

export default app;
