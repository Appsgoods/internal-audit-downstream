CREATE TABLE action_plan_activities (
  id TEXT PRIMARY KEY,
  action_plan_id TEXT NOT NULL REFERENCES action_plans(id),
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX apa_action_plan_idx ON action_plan_activities(action_plan_id);
CREATE INDEX apa_created_at_idx ON action_plan_activities(created_at);
CREATE INDEX apa_actor_role_idx ON action_plan_activities(actor_role);

CREATE TABLE monthly_cutoffs (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL UNIQUE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  cutoff_at TEXT,
  total_action_plans INTEGER NOT NULL DEFAULT 0,
  followed_up_count INTEGER NOT NULL DEFAULT 0,
  not_followed_up_count INTEGER NOT NULL DEFAULT 0,
  on_progress_count INTEGER NOT NULL DEFAULT 0,
  verified_in_period_count INTEGER NOT NULL DEFAULT 0,
  total_findings INTEGER NOT NULL DEFAULT 0,
  generated_at TEXT,
  generation_status TEXT NOT NULL DEFAULT 'Berjalan'
);
CREATE INDEX monthly_cutoffs_status_idx ON monthly_cutoffs(generation_status);

CREATE TABLE monthly_cutoff_items (
  id TEXT PRIMARY KEY,
  monthly_cutoff_id TEXT NOT NULL REFERENCES monthly_cutoffs(id),
  action_plan_id TEXT NOT NULL REFERENCES action_plans(id),
  finding_id TEXT NOT NULL REFERENCES findings(id),
  pic_id TEXT NOT NULL REFERENCES users(id),
  followup_flag TEXT NOT NULL,
  status_at_cutoff TEXT NOT NULL,
  is_on_progress INTEGER NOT NULL,
  latest_pic_activity_at TEXT,
  verified_at TEXT,
  UNIQUE(monthly_cutoff_id, action_plan_id)
);
CREATE INDEX mci_pic_idx ON monthly_cutoff_items(pic_id);
CREATE INDEX mci_status_idx ON monthly_cutoff_items(status_at_cutoff);

CREATE TABLE monthly_cutoff_corrections (
  id TEXT PRIMARY KEY,
  monthly_cutoff_id TEXT NOT NULL REFERENCES monthly_cutoffs(id),
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  before_json TEXT NOT NULL,
  after_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX mcc_cutoff_idx ON monthly_cutoff_corrections(monthly_cutoff_id, created_at);

CREATE TRIGGER monthly_cutoffs_final_no_update
BEFORE UPDATE ON monthly_cutoffs
WHEN OLD.generation_status = 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff is immutable');
END;

CREATE TRIGGER monthly_cutoffs_final_no_delete
BEFORE DELETE ON monthly_cutoffs
WHEN OLD.generation_status = 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff is immutable');
END;

CREATE TRIGGER monthly_cutoff_items_final_no_update
BEFORE UPDATE ON monthly_cutoff_items
WHEN (SELECT generation_status FROM monthly_cutoffs WHERE id = OLD.monthly_cutoff_id) = 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff items are immutable');
END;

CREATE TRIGGER monthly_cutoff_items_final_no_insert
BEFORE INSERT ON monthly_cutoff_items
WHEN (SELECT generation_status FROM monthly_cutoffs WHERE id = NEW.monthly_cutoff_id) = 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff items are immutable');
END;

CREATE TRIGGER monthly_cutoff_items_final_no_delete
BEFORE DELETE ON monthly_cutoff_items
WHEN (SELECT generation_status FROM monthly_cutoffs WHERE id = OLD.monthly_cutoff_id) = 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Final monthly cutoff items are immutable');
END;

CREATE TRIGGER monthly_cutoff_corrections_final_only
BEFORE INSERT ON monthly_cutoff_corrections
WHEN (SELECT generation_status FROM monthly_cutoffs WHERE id = NEW.monthly_cutoff_id) != 'Final'
BEGIN
  SELECT RAISE(ABORT, 'Monthly cutoff corrections require a Final snapshot');
END;

CREATE TRIGGER monthly_cutoff_corrections_no_update
BEFORE UPDATE ON monthly_cutoff_corrections
BEGIN
  SELECT RAISE(ABORT, 'Monthly cutoff corrections are immutable');
END;

CREATE TRIGGER monthly_cutoff_corrections_no_delete
BEFORE DELETE ON monthly_cutoff_corrections
BEGIN
  SELECT RAISE(ABORT, 'Monthly cutoff corrections are immutable');
END;
