-- Fondasi RBAC berjenjang, TTD terpusat, delegasi/acting, preferensi UI,
-- dan kolom jejak entitas. Semua aditif; data lama dibiarkan apa adanya
-- (tidak ada tanda tangan yang dipalsukan).

-- Level jabatan tanpa mengubah CHECK(role) lama (Admin/Auditor/PIC).
ALTER TABLE users ADD COLUMN job_level TEXT NOT NULL DEFAULT 'staff';
UPDATE users SET job_level = 'pic' WHERE role = 'PIC';
UPDATE users SET job_level = 'manager' WHERE role = 'Admin';

CREATE TABLE IF NOT EXISTS delegations (
  id TEXT PRIMARY KEY,
  delegator_id TEXT NOT NULL REFERENCES users(id),
  delegate_id TEXT NOT NULL REFERENCES users(id),
  scope TEXT NOT NULL DEFAULT 'final_approval',
  reason TEXT,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  revoked_by TEXT REFERENCES users(id),
  revoked_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS delegations_delegate_active_idx
  ON delegations(delegate_id, is_active, ends_at);

CREATE TABLE IF NOT EXISTS document_signatures (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  document_version INTEGER NOT NULL DEFAULT 1,
  signer_user_id TEXT REFERENCES users(id),
  signer_name TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  signer_type TEXT NOT NULL DEFAULT 'internal',
  signature_method TEXT NOT NULL DEFAULT 'digital',
  signature_ref TEXT,
  acting_as TEXT,
  delegation_id TEXT REFERENCES delegations(id),
  status TEXT NOT NULL DEFAULT 'pending',
  signed_at TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS document_signatures_entity_idx
  ON document_signatures(entity_type, entity_id, created_at);
CREATE INDEX IF NOT EXISTS document_signatures_signer_idx
  ON document_signatures(signer_user_id, status);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  hidden_sections TEXT NOT NULL DEFAULT '[]',
  compact_mode INTEGER NOT NULL DEFAULT 0,
  collapsed_sidebar INTEGER NOT NULL DEFAULT 0,
  default_view_findings TEXT,
  show_advanced_filters INTEGER NOT NULL DEFAULT 0,
  sidebar_accordion_state TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS action_plan_updates (
  id TEXT PRIMARY KEY,
  finding_id TEXT NOT NULL REFERENCES findings(id),
  action_plan_id TEXT REFERENCES action_plans(id),
  updated_by TEXT NOT NULL REFERENCES users(id),
  progress TEXT,
  note TEXT,
  evidence_refs TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS action_plan_updates_finding_idx
  ON action_plan_updates(finding_id, created_at);

-- Jejak ringkas temuan (kolom yang belum ada; verified/closed sudah ada).
ALTER TABLE findings ADD COLUMN due_date TEXT;
ALTER TABLE findings ADD COLUMN submitted_at TEXT;
ALTER TABLE findings ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN reviewed_at TEXT;
ALTER TABLE findings ADD COLUMN review_note TEXT;
ALTER TABLE findings ADD COLUMN approved_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN approved_at TEXT;
ALTER TABLE findings ADD COLUMN issued_to_pic_at TEXT;
ALTER TABLE findings ADD COLUMN plan_committed_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN plan_committed_at TEXT;
ALTER TABLE findings ADD COLUMN plan_reviewed_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN plan_reviewed_at TEXT;
ALTER TABLE findings ADD COLUMN plan_approved_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN plan_approved_at TEXT;
ALTER TABLE findings ADD COLUMN progress TEXT;
ALTER TABLE findings ADD COLUMN verification_submitted_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN verification_submitted_at TEXT;
ALTER TABLE findings ADD COLUMN verification_result TEXT;
ALTER TABLE findings ADD COLUMN closure_recommended_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN closure_recommended_at TEXT;
ALTER TABLE findings ADD COLUMN closure_approved_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN closure_approved_at TEXT;
ALTER TABLE findings ADD COLUMN reopened_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN reopened_at TEXT;

-- Jejak penugasan.
ALTER TABLE audit_assignments ADD COLUMN issued_by TEXT REFERENCES users(id);
ALTER TABLE audit_assignments ADD COLUMN issued_at TEXT;
ALTER TABLE audit_assignments ADD COLUMN document_no TEXT;
ALTER TABLE audit_assignments ADD COLUMN received_by TEXT REFERENCES users(id);
ALTER TABLE audit_assignments ADD COLUMN received_at TEXT;
ALTER TABLE audit_assignments ADD COLUMN auditee_ack_by TEXT REFERENCES users(id);
ALTER TABLE audit_assignments ADD COLUMN auditee_ack_at TEXT;
ALTER TABLE audit_assignments ADD COLUMN ack_method TEXT;
ALTER TABLE audit_assignments ADD COLUMN team_leader_id TEXT REFERENCES users(id);
ALTER TABLE audit_assignments ADD COLUMN members TEXT;

-- Jejak laporan.
ALTER TABLE audit_reports ADD COLUMN prepared_by TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN prepared_at TEXT;
ALTER TABLE audit_reports ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN reviewed_at TEXT;
ALTER TABLE audit_reports ADD COLUMN approved_by TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN approved_at TEXT;
ALTER TABLE audit_reports ADD COLUMN acting_as TEXT;
ALTER TABLE audit_reports ADD COLUMN delegation_id TEXT REFERENCES delegations(id);
ALTER TABLE audit_reports ADD COLUMN distributed_at TEXT;
ALTER TABLE audit_reports ADD COLUMN received_by TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN received_at TEXT;
ALTER TABLE audit_reports ADD COLUMN receipt_method TEXT;
ALTER TABLE audit_reports ADD COLUMN classification TEXT NOT NULL DEFAULT 'RAHASIA';
ALTER TABLE audit_reports ADD COLUMN recipients TEXT;

-- Jejak template.
ALTER TABLE audit_templates ADD COLUMN drafted_by TEXT REFERENCES users(id);
ALTER TABLE audit_templates ADD COLUMN drafted_at TEXT;
ALTER TABLE audit_templates ADD COLUMN reviewed_by TEXT REFERENCES users(id);
ALTER TABLE audit_templates ADD COLUMN reviewed_at TEXT;
ALTER TABLE audit_templates ADD COLUMN approved_by TEXT REFERENCES users(id);
ALTER TABLE audit_templates ADD COLUMN approved_at TEXT;
ALTER TABLE audit_templates ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE audit_templates ADD COLUMN berlaku_dari TEXT;
