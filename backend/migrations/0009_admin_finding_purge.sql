CREATE TABLE finding_purge_snapshot_scope (
  monthly_cutoff_id TEXT PRIMARY KEY
);

DROP TRIGGER monthly_cutoffs_final_no_update;
CREATE TRIGGER monthly_cutoffs_final_no_update
BEFORE UPDATE ON monthly_cutoffs
WHEN OLD.generation_status = 'Final'
  AND NOT EXISTS (
    SELECT 1 FROM finding_purge_snapshot_scope
    WHERE monthly_cutoff_id = OLD.id
  )
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff is immutable outside audited finding purge');
END;

DROP TRIGGER monthly_cutoff_items_final_no_delete;
CREATE TRIGGER monthly_cutoff_items_final_no_delete
BEFORE DELETE ON monthly_cutoff_items
WHEN (SELECT generation_status FROM monthly_cutoffs WHERE id = OLD.monthly_cutoff_id) = 'Final'
  AND NOT EXISTS (
    SELECT 1 FROM finding_purge_snapshot_scope
    WHERE monthly_cutoff_id = OLD.monthly_cutoff_id
  )
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff items are immutable outside audited finding purge');
END;
