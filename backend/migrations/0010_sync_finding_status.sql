WITH plan_counts AS (
  SELECT f.id AS finding_id,
         COUNT(ap.id) AS total,
         SUM(CASE WHEN ap.status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
         SUM(CASE WHEN ap.status = 'Perlu Perbaikan' THEN 1 ELSE 0 END) AS needs_repair,
         SUM(CASE WHEN ap.status = 'Jalan' THEN 1 ELSE 0 END) AS in_progress,
         SUM(CASE WHEN ap.status = 'Belum Jalan' THEN 1 ELSE 0 END) AS not_started,
         SUM(CASE WHEN ap.status = 'Selesai' THEN 1 ELSE 0 END) AS waiting
  FROM findings f
  LEFT JOIN action_plans ap ON ap.finding_id = f.id AND ap.archived_at IS NULL
  WHERE f.archived_at IS NULL
  GROUP BY f.id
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
  WHERE plan_counts.finding_id = findings.id
)
WHERE archived_at IS NULL;
