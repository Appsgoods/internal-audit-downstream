export function syncFindingStatusStatement(
  db: D1Database,
  findingId: string,
  updatedAt = new Date().toISOString()
): D1PreparedStatement {
  return db.prepare(
    `WITH plan_counts AS (
       SELECT COUNT(*) AS total,
              SUM(CASE WHEN status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
              SUM(CASE WHEN status = 'Perlu Perbaikan' THEN 1 ELSE 0 END) AS needs_repair,
              SUM(CASE WHEN status = 'Jalan' THEN 1 ELSE 0 END) AS in_progress,
              SUM(CASE WHEN status = 'Belum Jalan' THEN 1 ELSE 0 END) AS not_started,
              SUM(CASE WHEN status = 'Selesai' THEN 1 ELSE 0 END) AS waiting
       FROM action_plans
       WHERE finding_id = ? AND archived_at IS NULL
     )
     UPDATE findings
     SET status = (
       SELECT CASE
         WHEN total = 0 THEN 'Open'
         WHEN verified = total THEN 'Closed'
         WHEN needs_repair > 0 THEN 'Perlu Perbaikan'
         WHEN in_progress > 0 OR (not_started > 0 AND not_started < total) THEN 'In Progress'
         WHEN not_started = total THEN 'Open'
         WHEN waiting > 0 THEN 'Menunggu Verifikasi'
         ELSE 'Open'
       END
       FROM plan_counts
     ), updated_at = ?
     WHERE id = ? AND archived_at IS NULL`
  ).bind(findingId, updatedAt, findingId);
}
