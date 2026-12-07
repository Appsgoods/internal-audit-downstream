export type PeriodBounds = {
  period: string;
  start: string;
  end: string;
};

export function getPeriodBounds(period: string): PeriodBounds | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return null;
  const [yearText, monthText] = period.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
  return { period, start: start.toISOString(), end: end.toISOString() };
}

export function previousMonthPeriod(at: Date): string {
  const date = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function generateMonthlyCutoff(db: D1Database, period: string, generatedAt = new Date()) {
  const bounds = getPeriodBounds(period);
  if (!bounds) throw new Error("Invalid monthly cutoff period");
  if (bounds.end >= generatedAt.toISOString()) {
    throw new Error("Monthly cutoff can only be generated after the period has ended");
  }

  const id = crypto.randomUUID();
  const generatedAtIso = generatedAt.toISOString();
  const closedFindingsAtCutoff = `(SELECT COUNT(*) FROM (
    SELECT finding_id FROM monthly_cutoff_items
    WHERE monthly_cutoff_id = monthly_cutoffs.id
    GROUP BY finding_id
    HAVING SUM(CASE WHEN status_at_cutoff = 'Terverifikasi' THEN 0 ELSE 1 END) = 0
  ))`;
  const results = await db.batch([
    db.prepare(
      `INSERT INTO monthly_cutoffs (id, period, period_start, period_end, cutoff_at, generation_status)
       VALUES (?, ?, ?, ?, ?, 'Berjalan')
       ON CONFLICT(period) DO NOTHING`
    ).bind(id, bounds.period, bounds.start, bounds.end, generatedAtIso),
    db.prepare(
      `INSERT INTO monthly_cutoff_items
       (id, monthly_cutoff_id, action_plan_id, finding_id, pic_id, followup_flag,
        status_at_cutoff, is_on_progress, latest_pic_activity_at, verified_at)
       SELECT lower(hex(randomblob(16))), mc.id, ap.id, f.id, ap.pic_id,
              CASE WHEN EXISTS (
                SELECT 1 FROM action_plan_activities apa
                WHERE apa.action_plan_id = ap.id AND apa.actor_role = 'PIC'
                  AND apa.actor_user_id = ap.pic_id
                  AND apa.created_at >= ? AND apa.created_at <= ?
              ) THEN 'Follow-up' ELSE 'Tidak ada follow-up' END,
              ap.status, CASE WHEN ap.status = 'Jalan' THEN 1 ELSE 0 END,
              (SELECT MAX(apa.created_at) FROM action_plan_activities apa
               WHERE apa.action_plan_id = ap.id AND apa.actor_role = 'PIC'
                 AND apa.actor_user_id = ap.pic_id
                 AND apa.created_at >= ? AND apa.created_at <= ?),
              CASE WHEN ap.verified_at >= ? AND ap.verified_at <= ? THEN ap.verified_at ELSE NULL END
       FROM action_plans ap
       JOIN findings f ON f.id = ap.finding_id
       JOIN monthly_cutoffs mc ON mc.period = ?
       WHERE mc.generation_status = 'Berjalan'
         AND ap.created_at <= ? AND (ap.archived_at IS NULL OR ap.archived_at > ?)
         AND f.created_at <= ? AND (f.archived_at IS NULL OR f.archived_at > ?)
       ON CONFLICT(monthly_cutoff_id, action_plan_id) DO NOTHING`
    ).bind(
      bounds.start, bounds.end, bounds.start, bounds.end, bounds.start, bounds.end,
      bounds.period, bounds.end, bounds.end, bounds.end, bounds.end
    ),
    db.prepare(
      `UPDATE monthly_cutoffs
       SET cutoff_at = ?, generated_at = ?,
           total_action_plans = (SELECT COUNT(*) FROM monthly_cutoff_items WHERE monthly_cutoff_id = monthly_cutoffs.id),
           followed_up_count = (SELECT COUNT(*) FROM monthly_cutoff_items WHERE monthly_cutoff_id = monthly_cutoffs.id AND followup_flag = 'Follow-up'),
           not_followed_up_count = (SELECT COUNT(*) FROM monthly_cutoff_items WHERE monthly_cutoff_id = monthly_cutoffs.id AND followup_flag = 'Tidak ada follow-up'),
           on_progress_count = (SELECT COUNT(*) FROM monthly_cutoff_items WHERE monthly_cutoff_id = monthly_cutoffs.id AND is_on_progress = 1),
           verified_in_period_count = (SELECT COUNT(*) FROM monthly_cutoff_items WHERE monthly_cutoff_id = monthly_cutoffs.id AND verified_at IS NOT NULL),
           total_findings = (
             SELECT COUNT(DISTINCT f.id) FROM findings f
             WHERE f.created_at <= monthly_cutoffs.period_end
               AND (f.archived_at IS NULL OR f.archived_at > monthly_cutoffs.period_end)
           ),
           findings_added_count = (
             SELECT COUNT(*) FROM findings f
             WHERE f.created_at >= monthly_cutoffs.period_start
               AND f.created_at <= monthly_cutoffs.period_end
           ),
           findings_closed_count = ${closedFindingsAtCutoff},
           findings_open_count = (
             SELECT COUNT(DISTINCT f.id) FROM findings f
             WHERE f.created_at <= monthly_cutoffs.period_end
               AND (f.archived_at IS NULL OR f.archived_at > monthly_cutoffs.period_end)
           ) - ${closedFindingsAtCutoff},
           generation_status = 'Final'
       WHERE period = ? AND generation_status = 'Berjalan'`
    ).bind(generatedAtIso, generatedAtIso, bounds.period),
  ]);

  const cutoff = await db.prepare(
    "SELECT id, period, generation_status FROM monthly_cutoffs WHERE period = ?"
  ).bind(bounds.period).first<{ id: string; period: string; generation_status: string }>();
  if (!cutoff) throw new Error(`Monthly cutoff generation did not persist for ${bounds.period}`);
  return { ...cutoff, generated: (results[0]?.meta.changes ?? 0) > 0 };
}

export async function generatePreviousMonthCutoff(db: D1Database, at = new Date()) {
  return generateMonthlyCutoff(db, previousMonthPeriod(at), at);
}
