-- Draft Report resmi yang dapat diedit per bagian, dikunci saat final, dan
-- melacak temuan/action plan yang dibuat otomatis dari setiap baris tabel
-- Action Plan pada report.
CREATE TABLE audit_reports (
  id TEXT PRIMARY KEY,
  assignment_id TEXT REFERENCES audit_assignments(id),
  parent_id TEXT REFERENCES audit_reports(id),
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft', -- draft | final | superseded
  header_json TEXT NOT NULL,
  findings_json TEXT NOT NULL,
  document_hash TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  locked_at TEXT
);
CREATE INDEX audit_reports_assignment_idx ON audit_reports(assignment_id, created_at DESC);
CREATE INDEX audit_reports_status_idx ON audit_reports(status, updated_at DESC);
CREATE INDEX audit_reports_parent_idx ON audit_reports(parent_id);

CREATE TABLE audit_report_followups (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  report_finding_key TEXT NOT NULL,
  finding_id TEXT NOT NULL REFERENCES findings(id),
  action_plan_id TEXT NOT NULL REFERENCES action_plans(id),
  created_at TEXT NOT NULL
);
CREATE INDEX audit_report_followups_report_idx ON audit_report_followups(report_id);
