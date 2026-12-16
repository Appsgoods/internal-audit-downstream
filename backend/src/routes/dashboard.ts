import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

/*
 * Endpoint dashboard dioptimalkan untuk kuota paket gratis Cloudflare:
 * - Agregasi findings digabung dalam SATU pemindaian tabel (status, prioritas,
 *   dan matriks risiko dihitung sekaligus di memori), bukan tiga query GROUP BY.
 * - Agregasi action plans juga satu pemindaian (status, overdue, aging).
 * - Kelima query independen dijalankan paralel dengan Promise.all.
 * Bentuk respons tidak berubah.
 */
app.get("/", async (c) => {
  const user = c.get("user");
  const isPIC = user.role === "PIC";

  const scopeFinding = isPIC
    ? "AND EXISTS (SELECT 1 FROM action_plans ap WHERE ap.finding_id = f.id AND ap.pic_id = ? AND ap.archived_at IS NULL)"
    : "";
  const bindFinding: unknown[] = isPIC ? [user.id] : [];

  const scopePlan = isPIC ? "AND ap.pic_id = ?" : "";
  const bindPlan: unknown[] = isPIC ? [user.id] : [];

  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => dateParts.find((item) => item.type === type)?.value || "";
  const today = `${part("year")}-${part("month")}-${part("day")}`;

  // 1. Semua agregasi findings dalam satu pemindaian (status + prioritas + matriks risiko).
  const findingsAggPromise = runQuery(
    c.env.DB,
    `SELECT f.status, f.prioritas, f.likelihood, f.impact, COUNT(*) AS n
       FROM findings f
       WHERE f.archived_at IS NULL ${scopeFinding}
       GROUP BY f.status, f.prioritas, f.likelihood, f.impact`,
    bindFinding
  ).all<{ status: string; prioritas: string; likelihood: number | null; impact: number | null; n: number }>();

  // 2. Semua agregasi action plans dalam satu pemindaian (status + overdue + aging).
  const plansAggPromise = runQuery(
    c.env.DB,
    `SELECT ap.status, COUNT(*) AS n,
            COALESCE(SUM(CASE WHEN ap.target_tanggal < ? THEN 1 ELSE 0 END), 0) AS overdue_n,
            COALESCE(SUM(CASE WHEN ap.target_tanggal >= ? AND ap.target_tanggal <= date(?, '+7 day') THEN 1 ELSE 0 END), 0) AS due_soon_n,
            COALESCE(SUM(CASE WHEN ap.target_tanggal > date(?, '+7 day') THEN 1 ELSE 0 END), 0) AS on_track_n
       FROM action_plans ap
       JOIN findings f ON f.id = ap.finding_id
       WHERE ap.archived_at IS NULL AND f.archived_at IS NULL ${scopePlan}
       GROUP BY ap.status`,
    [today, today, today, today, ...bindPlan]
  ).all<{ status: string; n: number; overdue_n: number; due_soon_n: number; on_track_n: number }>();

  // 3. Temuan terbaru.
  const recentPromise = runQuery(
    c.env.DB,
    `SELECT f.id, f.nomor, f.judul, f.prioritas, f.status, f.created_at
       FROM findings f WHERE f.archived_at IS NULL ${scopeFinding}
       ORDER BY f.created_at DESC LIMIT 5`,
    bindFinding
  ).all();

  // 4. Snapshot cut-off bulanan.
  // Auditor/Admin: pakai kolom ringkasan yang sudah dihitung saat snapshot dibuat
  // (total_action_plans, followed_up_count, dst.) — hanya membaca 6 baris,
  // bukan ribuan item. PIC tetap dihitung dari item miliknya sendiri.
  const monthlyPromise = isPIC
    ? runQuery(
        c.env.DB,
        `WITH latest AS (
            SELECT id, period FROM monthly_cutoffs
            WHERE generation_status = 'Selesai'
            ORDER BY period DESC LIMIT 6
          )
          SELECT latest.period AS bulan,
                 COUNT(mci.action_plan_id) AS total,
                 COALESCE(SUM(CASE WHEN mci.followup_flag = 'Sudah' THEN 1 ELSE 0 END), 0) AS followed_up,
                 COALESCE(SUM(CASE WHEN mci.followup_flag = 'Belum' THEN 1 ELSE 0 END), 0) AS not_followed_up,
                 COALESCE(SUM(CASE WHEN mci.is_on_progress = 1 THEN 1 ELSE 0 END), 0) AS on_progress,
                 COALESCE(SUM(CASE WHEN mci.status_at_cutoff = 'Terverifikasi' THEN 1 ELSE 0 END), 0) AS verified
          FROM latest
          LEFT JOIN monthly_cutoff_items mci ON mci.monthly_cutoff_id = latest.id AND mci.pic_id = ?
          GROUP BY latest.period
          ORDER BY latest.period DESC`,
        [user.id]
      ).all<{ bulan: string; total: number; followed_up: number; not_followed_up: number; on_progress: number; verified: number }>()
    : runQuery(
        c.env.DB,
        `SELECT period AS bulan, total_action_plans AS total, followed_up_count AS followed_up,
                not_followed_up_count AS not_followed_up, on_progress_count AS on_progress,
                verified_in_period_count AS verified
           FROM monthly_cutoffs
           WHERE generation_status = 'Selesai'
           ORDER BY period DESC LIMIT 6`,
        []
      ).all<{ bulan: string; total: number; followed_up: number; not_followed_up: number; on_progress: number; verified: number }>();

  // 5. Worklist prioritas (PIC hanya melihat miliknya).
  const worklistPromise = runQuery(
    c.env.DB,
    `SELECT ap.id, ap.finding_id, f.judul, f.prioritas, ap.tindakan, ap.status, ap.target_tanggal,
            CAST(julianday(?) - julianday(ap.target_tanggal) AS INTEGER) AS days_overdue
       FROM action_plans ap
       JOIN findings f ON f.id = ap.finding_id
       WHERE ap.archived_at IS NULL AND f.archived_at IS NULL AND ap.status != 'Terverifikasi' ${scopePlan}
       ORDER BY (ap.target_tanggal < ?) DESC, ap.target_tanggal ASC LIMIT 10`,
    [today, ...bindPlan, today]
  ).all();

  const [findingsAgg, plansAgg, recentRows, monthlyRows, worklistRows] = await Promise.all([
    findingsAggPromise, plansAggPromise, recentPromise, monthlyPromise, worklistPromise,
  ]);

  const findings: Record<string, number> = {
    Open: 0, "In Progress": 0, "Menunggu Verifikasi": 0, "Perlu Perbaikan": 0, Closed: 0,
  };
  const prioritas: Record<string, number> = { Tinggi: 0, Sedang: 0, Rendah: 0 };
  const riskMap = new Map<string, { likelihood: number; impact: number; n: number }>();
  for (const r of findingsAgg.results ?? []) {
    if (r.status in findings) findings[r.status] += r.n;
    if (r.prioritas in prioritas) prioritas[r.prioritas] += r.n;
    if (r.likelihood != null && r.impact != null) {
      const key = `${r.likelihood}|${r.impact}`;
      const existing = riskMap.get(key);
      if (existing) existing.n += r.n;
      else riskMap.set(key, { likelihood: Number(r.likelihood), impact: Number(r.impact), n: r.n });
    }
  }
  const totalFindings = Object.values(findings).reduce((s, n) => s + n, 0);
  const closed = findings.Closed || 0;
  const progressPercent = totalFindings > 0 ? Math.round((closed / totalFindings) * 100) : 0;

  const action_plans: Record<string, number> = {
    "Belum Jalan": 0, Jalan: 0, Selesai: 0, Terverifikasi: 0, "Perlu Perbaikan": 0,
  };
  let overdueCount = 0;
  const aging = { overdue: 0, due_soon: 0, on_track: 0 };
  for (const r of plansAgg.results ?? []) {
    if (r.status in action_plans) action_plans[r.status] = r.n;
    if (r.status !== "Terverifikasi") {
      overdueCount += r.overdue_n;
      aging.overdue += r.overdue_n;
      aging.due_soon += r.due_soon_n;
      aging.on_track += r.on_track_n;
    }
  }

  return c.json({
    role: user.role,
    total_findings: totalFindings,
    closed_count: closed,
    progress_percent: progressPercent,
    overdue_count: overdueCount,
    findings,
    prioritas,
    action_plans,
    recent: recentRows.results ?? [],
    monthly_cutoff: monthlyRows.results ?? [],
    aging,
    risk_matrix: [...riskMap.values()],
    worklist: worklistRows.results ?? [],
  });
});

export default app;
