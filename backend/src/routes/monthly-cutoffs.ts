import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

app.get("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") {
    const rows = await c.env.DB.prepare(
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
       GROUP BY mc.id ORDER BY mc.period DESC LIMIT 12`
    ).bind(user.id, user.id, user.id).all();
    return c.json({ data: rows.results ?? [] });
  }

  const rows = await c.env.DB.prepare(
    `SELECT period, total_action_plans, followed_up_count, not_followed_up_count,
            on_progress_count, verified_in_period_count, total_findings,
            findings_added_count, findings_closed_count, findings_open_count
     FROM monthly_cutoffs WHERE generation_status = 'Final'
     ORDER BY period DESC LIMIT 12`
  ).all();
  return c.json({ data: rows.results ?? [] });
});

app.get("/:period", async (c) => {
  const user = c.get("user");
  const period = c.req.param("period");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    return c.json({ message: "Periode harus berformat YYYY-MM" }, 400);
  }

  const cutoff = await c.env.DB.prepare(
    `SELECT id, period, period_start, period_end, cutoff_at, total_action_plans,
            followed_up_count, not_followed_up_count, on_progress_count,
            verified_in_period_count, total_findings, findings_added_count,
            findings_closed_count, findings_open_count, generated_at, generation_status
     FROM monthly_cutoffs WHERE period = ? AND generation_status = 'Final'`
  ).bind(period).first<Record<string, unknown>>();
  if (!cutoff) return c.json({ message: "Snapshot bulanan tidak ditemukan" }, 404);

  const picFilter = user.role === "PIC" ? "AND mci.pic_id = ?" : "";
  const binds = user.role === "PIC" ? [cutoff.id, user.id] : [cutoff.id];
  const rows = await c.env.DB.prepare(
    `SELECT mci.action_plan_id, mci.finding_id, mci.pic_id, mci.followup_flag,
            mci.status_at_cutoff, mci.is_on_progress, mci.latest_pic_activity_at,
            mci.verified_at, f.nomor, f.judul, f.created_at, u.nama AS pic_nama
     FROM monthly_cutoff_items mci
     JOIN findings f ON f.id = mci.finding_id
     JOIN users u ON u.id = mci.pic_id
     WHERE mci.monthly_cutoff_id = ? ${picFilter}
     ORDER BY f.nomor, u.nama`
  ).bind(...binds).all<{
    action_plan_id: string;
    finding_id: string;
    pic_id: string;
    followup_flag: string;
    status_at_cutoff: string;
    is_on_progress: number;
    latest_pic_activity_at: string | null;
    verified_at: string | null;
    nomor: string;
    judul: string;
    created_at: string;
    pic_nama: string;
  }>();

  if (user.role === "PIC") {
    const items = rows.results ?? [];
    const summary = {
      ...cutoff,
      total_action_plans: items.length,
      followed_up_count: items.filter((item) => item.followup_flag === "Follow-up").length,
      not_followed_up_count: items.filter((item) => item.followup_flag === "Tidak ada follow-up").length,
      on_progress_count: items.filter((item) => item.is_on_progress === 1).length,
      verified_in_period_count: items.filter((item) => item.verified_at !== null).length,
      total_findings: new Set(items.map((item) => item.finding_id)).size,
      findings_added_count: new Set(items
        .filter((item) => item.created_at >= String(cutoff.period_start) && item.created_at <= String(cutoff.period_end))
        .map((item) => item.finding_id)).size,
      findings_closed_count: [...items.reduce((byFinding, item) => {
        const statuses = byFinding.get(item.finding_id) ?? [];
        statuses.push(String(item.status_at_cutoff));
        byFinding.set(item.finding_id, statuses);
        return byFinding;
      }, new Map<string, string[]>()).values()]
        .filter((statuses) => statuses.length > 0 && statuses.every((status) => status === "Terverifikasi")).length,
      findings_open_count: 0,
    };
    summary.findings_open_count = summary.total_findings - summary.findings_closed_count;
    return c.json({ data: { ...summary, items } });
  }

  return c.json({ data: { ...cutoff, items: rows.results ?? [] } });
});

export default app;
