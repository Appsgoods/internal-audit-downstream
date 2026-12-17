-- Tahap perbaikan P3: PKPT dapat merujuk objek Audit Universe, dan satu
-- penugasan audit boleh melibatkan lebih dari satu auditor (tim).
ALTER TABLE audit_pkpt ADD COLUMN universe_id TEXT REFERENCES audit_universe(id);

CREATE TABLE audit_assignment_auditors (
  assignment_id TEXT NOT NULL REFERENCES audit_assignments(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (assignment_id, user_id)
);
CREATE INDEX audit_assignment_auditors_user_idx ON audit_assignment_auditors(user_id);
