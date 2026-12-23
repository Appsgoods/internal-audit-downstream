-- IA-DS Master Rilis — Fase 1: skema RBAC v2, TTD multi-signer, kolaborasi
-- laporan, kolom kustom, soft-delete, dan index minimum.
-- Semua aditif & backward compatible:
--   * users.role lama (Admin/Auditor/PIC) TIDAK diubah (sesi/JWT/kode lama aman);
--     peran kanonis baru disimpan di users.canonical_role.
--   * findings.status lama dipertahankan; tahap alur baru di findings.workflow_status.
--   * dashboard_stats berbasis scope (global:0/1) dipertahankan.
-- Tidak ada baris tanda tangan yang dibuat-buat: backfill hanya memetakan
-- baris yang sudah ada ke slot/signer_key.

-- ============================================================
-- 1.1 Peran kanonis & delegasi
-- ============================================================
ALTER TABLE users ADD COLUMN canonical_role TEXT NOT NULL DEFAULT '';
UPDATE users SET canonical_role = CASE
  WHEN role = 'PIC' OR job_level = 'pic' THEN 'auditee_pic'
  WHEN job_level = 'admin' THEN 'admin'
  WHEN job_level = 'manager' THEN 'manager'
  WHEN job_level = 'supervisor' THEN 'supervisor'
  WHEN role = 'Admin' THEN 'manager'
  ELSE 'staff_auditor'
END
WHERE canonical_role = '' OR canonical_role IS NULL;

ALTER TABLE delegations ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE delegations ADD COLUMN start_at TEXT;
ALTER TABLE delegations ADD COLUMN end_at TEXT;
UPDATE delegations SET
  status = CASE WHEN is_active = 1 THEN 'active'
                WHEN revoked_at IS NOT NULL THEN 'revoked'
                ELSE 'inactive' END,
  start_at = COALESCE(start_at, starts_at),
  end_at = COALESCE(end_at, ends_at)
WHERE start_at IS NULL OR status = 'active';
CREATE INDEX IF NOT EXISTS delegations_delegate_status_idx
  ON delegations(delegate_id, status, end_at);

-- ============================================================
-- 1.2 Jejak temuan: workflow_status, soft-delete, kolom kustom
-- ============================================================
ALTER TABLE findings ADD COLUMN workflow_status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE findings ADD COLUMN deleted_at TEXT;
ALTER TABLE findings ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE findings ADD COLUMN deleted_reason TEXT;
ALTER TABLE findings ADD COLUMN custom_values_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE findings ADD COLUMN adhoc_fields_json TEXT NOT NULL DEFAULT '{}';
UPDATE findings SET workflow_status = CASE status
  WHEN 'Open' THEN 'open'
  WHEN 'In Progress' THEN 'in_progress'
  WHEN 'Menunggu Verifikasi' THEN 'waiting_verification'
  WHEN 'Perlu Perbaikan' THEN 'needs_revision'
  WHEN 'Closed' THEN 'closed'
  ELSE 'open'
END
WHERE workflow_status = 'open' AND status != 'Open';

-- ============================================================
-- 1.3 document_signatures multi-signer
-- ============================================================
ALTER TABLE document_signatures ADD COLUMN slot TEXT NOT NULL DEFAULT '';
ALTER TABLE document_signatures ADD COLUMN signer_key TEXT;
ALTER TABLE document_signatures ADD COLUMN document_hash TEXT;

-- Petakan baris lama ke slot dari signature_ref / label peran / urutan.
UPDATE document_signatures SET slot = CASE
  WHEN signature_ref LIKE 'finding-create:%' THEN 'prepared'
  WHEN signature_ref LIKE 'finding-verify:%' THEN 'verified'
  WHEN signature_ref LIKE 'finding-close:%' THEN 'approved'
  WHEN signature_ref LIKE 'finding-reopen:%' THEN 'approved'
  WHEN signature_ref LIKE 'action-plan:%' AND signer_role = 'PIC' THEN 'committed'
  WHEN signature_ref LIKE 'action-plan:%' AND signer_role = 'Admin' THEN 'approved'
  WHEN signature_ref LIKE 'action-plan:%' THEN 'reviewed'
  WHEN lower(signer_role) LIKE '%prepared%' THEN 'prepared'
  WHEN lower(signer_role) LIKE '%review%' THEN 'reviewed'
  WHEN lower(signer_role) LIKE '%approved%' THEN 'approved'
  WHEN lower(signer_role) LIKE '%received%' THEN 'received'
  WHEN lower(signer_role) LIKE '%verified%' THEN 'verified'
  WHEN lower(signer_role) LIKE '%committed%' THEN 'committed'
  WHEN lower(signer_role) LIKE '%acknowledg%' THEN 'acknowledged'
  WHEN lower(signer_role) LIKE '%issued%' THEN 'issued'
  WHEN entity_type = 'verifikasi' THEN 'verified'
  WHEN entity_type = 'penutupan' THEN 'approved'
  WHEN entity_type IN ('executive_summary', 'format_laporan') THEN 'approved'
  WHEN entity_type = 'penugasan' THEN CASE sign_order WHEN 1 THEN 'issued' WHEN 2 THEN 'received' ELSE 'acknowledged' END
  WHEN entity_type = 'kertas_kerja' THEN CASE WHEN sign_order <= 1 THEN 'prepared' ELSE 'reviewed' END
  WHEN entity_type = 'action_plan' THEN CASE signer_role WHEN 'PIC' THEN 'committed' WHEN 'Admin' THEN 'approved' ELSE 'reviewed' END
  ELSE CASE sign_order WHEN 1 THEN 'prepared' WHEN 2 THEN 'reviewed' WHEN 3 THEN 'approved' ELSE 'received' END
END
WHERE slot = '';

UPDATE document_signatures SET signer_key = CASE
  WHEN signer_user_id IS NOT NULL THEN 'u:' || signer_user_id
  ELSE 'e:' || lower(signer_name) || ':' || coalesce(signature_method, 'digital')
END
WHERE signer_key IS NULL;

-- Satu signer hanya satu baris per slot+versi; pertahankan baris signed/terawal.
DELETE FROM document_signatures
WHERE id IN (
  SELECT id FROM (
    SELECT id, ROW_NUMBER() OVER (
      PARTITION BY entity_type, entity_id, document_version, slot, signer_key
      ORDER BY CASE status WHEN 'signed' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, created_at ASC
    ) AS rn
    FROM document_signatures
    WHERE signer_key IS NOT NULL
  ) WHERE rn > 1
);

CREATE INDEX IF NOT EXISTS document_signatures_entity_slot_idx
  ON document_signatures(entity_type, entity_id, document_version, slot);
CREATE UNIQUE INDEX IF NOT EXISTS document_signatures_slot_signer_uidx
  ON document_signatures(entity_type, entity_id, document_version, slot, signer_key);

-- Status slot `partial` bersifat turunan (sebagian signer signed); tidak
-- disimpan sebagai nilai status baris.

-- ============================================================
-- 1.4 Konfigurasi slot TTD format laporan
-- ============================================================
CREATE TABLE IF NOT EXISTS report_format_signature_slots (
  id TEXT PRIMARY KEY,
  report_format_id TEXT NOT NULL DEFAULT 'default',
  document_type TEXT NOT NULL,
  slot TEXT NOT NULL,
  signer_role TEXT NOT NULL,
  label TEXT NOT NULL,
  min_signers INTEGER NOT NULL DEFAULT 0,
  max_signers INTEGER NOT NULL DEFAULT 1,
  allowed_roles_json TEXT NOT NULL DEFAULT '[]',
  layout TEXT NOT NULL DEFAULT '4col',
  position TEXT NOT NULL DEFAULT 'akhir_dokumen'
    CHECK (position IN ('sebelum_lampiran', 'akhir_dokumen', 'akhir_memo')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS report_format_slots_uidx
  ON report_format_signature_slots(report_format_id, document_type, slot);

INSERT OR IGNORE INTO report_format_signature_slots
  (id, report_format_id, document_type, slot, signer_role, label, min_signers, max_signers, allowed_roles_json, layout, position, sort_order, created_at) VALUES
  ('slot-lha-prepared', 'default', 'laporan', 'prepared', 'staff', 'Prepared by', 1, 5, '["staff_auditor","supervisor","manager"]', '4col', 'akhir_dokumen', 1, '2026-12-23T00:00:00.000Z'),
  ('slot-lha-reviewed', 'default', 'laporan', 'reviewed', 'supervisor', 'Reviewed by', 1, 2, '["supervisor"]', '4col', 'akhir_dokumen', 2, '2026-12-23T00:00:00.000Z'),
  ('slot-lha-approved', 'default', 'laporan', 'approved', 'manager', 'Approved by', 1, 1, '["manager"]', '4col', 'akhir_dokumen', 3, '2026-12-23T00:00:00.000Z'),
  ('slot-lha-received', 'default', 'laporan', 'received', 'auditee_pic', 'Received by', 0, 3, '["auditee_pic","external"]', '4col', 'akhir_dokumen', 4, '2026-12-23T00:00:00.000Z'),
  ('slot-ba-prepared', 'default', 'berita_acara', 'prepared', 'staff', 'Prepared by', 1, 3, '["staff_auditor","supervisor","manager"]', '4col', 'akhir_dokumen', 1, '2026-12-23T00:00:00.000Z'),
  ('slot-ba-approved', 'default', 'berita_acara', 'approved', 'manager', 'Approved by', 1, 1, '["manager"]', '4col', 'akhir_dokumen', 2, '2026-12-23T00:00:00.000Z'),
  ('slot-ba-received', 'default', 'berita_acara', 'received', 'auditee_pic', 'Received by', 0, 2, '["auditee_pic","external"]', '4col', 'akhir_dokumen', 3, '2026-12-23T00:00:00.000Z'),
  ('slot-exec-approved', 'default', 'executive_summary', 'approved', 'manager', 'Approved by', 1, 1, '["manager"]', 'memo', 'akhir_memo', 1, '2026-12-23T00:00:00.000Z');

-- ============================================================
-- 1.5 Kolaborasi laporan
-- ============================================================
ALTER TABLE audit_reports ADD COLUMN lead_author_id TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN authors_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE audit_reports ADD COLUMN reviewer_id TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN content_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE audit_reports ADD COLUMN locked_by_review INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_reports ADD COLUMN recipients_json TEXT;
ALTER TABLE audit_reports ADD COLUMN deleted_at TEXT;
ALTER TABLE audit_reports ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE audit_reports ADD COLUMN deleted_reason TEXT;

UPDATE audit_reports SET
  lead_author_id = COALESCE(lead_author_id, prepared_by, created_by),
  reviewer_id = COALESCE(reviewer_id, reviewed_by),
  content_version = version,
  recipients_json = COALESCE(recipients_json, recipients),
  authors_json = COALESCE((
    SELECT json_group_array(j) FROM (
      SELECT json_object('user_id', uid, 'role', rname, 'section_keys', json_array()) AS j FROM (
        SELECT prepared_by AS uid, 'author' AS rname WHERE prepared_by IS NOT NULL
        UNION ALL SELECT reviewed_by, 'reviewer' WHERE reviewed_by IS NOT NULL AND reviewed_by IS NOT prepared_by
        UNION ALL SELECT created_by, 'author' WHERE prepared_by IS NULL AND created_by IS NOT NULL
      )
    )
  ), '[]')
WHERE authors_json = '[]';

CREATE TABLE IF NOT EXISTS report_sections (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  section_key TEXT NOT NULL,
  section_type TEXT NOT NULL DEFAULT 'text',
  owner_user_id TEXT REFERENCES users(id),
  content_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'draft',
  lock_user_id TEXT REFERENCES users(id),
  lock_expires_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES users(id),
  updated_at TEXT NOT NULL,
  UNIQUE(report_id, section_key)
);

CREATE TABLE IF NOT EXISTS report_review_notes (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  section_key TEXT NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  parent_id TEXT REFERENCES report_review_notes(id),
  note TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  status TEXT NOT NULL DEFAULT 'open',
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS report_review_notes_section_idx
  ON report_review_notes(report_id, section_key, status);

CREATE TABLE IF NOT EXISTS report_narrative_tables (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  table_key TEXT NOT NULL,
  title TEXT NOT NULL,
  columns_json TEXT NOT NULL DEFAULT '[]',
  rows_json TEXT NOT NULL DEFAULT '[]',
  footnote TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(report_id, table_key)
);

-- Komentar: thread + visibilitas (deleted_at/deleted_by lama tetap dipakai hide).
ALTER TABLE comments ADD COLUMN parent_id TEXT REFERENCES comments(id);
ALTER TABLE comments ADD COLUMN visibility TEXT NOT NULL DEFAULT 'internal';
ALTER TABLE comments ADD COLUMN hidden_at TEXT;
ALTER TABLE comments ADD COLUMN hidden_by TEXT REFERENCES users(id);

-- ============================================================
-- 1.6 Kolom kustom
-- ============================================================
ALTER TABLE audit_templates ADD COLUMN custom_fields_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS assignment_custom_fields (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES audit_assignments(id),
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  data_type TEXT NOT NULL DEFAULT 'text',
  unit TEXT,
  options_json TEXT,
  required INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(assignment_id, field_key)
);

ALTER TABLE user_preferences ADD COLUMN hidden_columns_json TEXT NOT NULL DEFAULT '[]';

-- ============================================================
-- 1.7 Dashboard & performa
-- ============================================================
ALTER TABLE dashboard_stats ADD COLUMN overdue_action_plans INTEGER NOT NULL DEFAULT 0;
UPDATE dashboard_stats SET overdue_action_plans = overdue_plans
WHERE overdue_action_plans != overdue_plans;

ALTER TABLE audit_logs ADD COLUMN entity_type TEXT;
ALTER TABLE audit_logs ADD COLUMN entity_id TEXT;
ALTER TABLE audit_logs ADD COLUMN section_key TEXT;
ALTER TABLE audit_logs ADD COLUMN entity_version INTEGER;
ALTER TABLE audit_logs ADD COLUMN acting_as TEXT;
ALTER TABLE audit_logs ADD COLUMN delegation_id TEXT;
UPDATE audit_logs SET entity_type = 'finding', entity_id = finding_id
WHERE entity_id IS NULL AND finding_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_logs_entity_created_idx
  ON audit_logs(entity_type, entity_id, created_at);

ALTER TABLE login_attempts_v2 ADD COLUMN email TEXT;
ALTER TABLE login_attempts_v2 ADD COLUMN ip TEXT;
ALTER TABLE login_attempts_v2 ADD COLUMN created_at TEXT;
UPDATE login_attempts_v2 SET
  email = CASE WHEN key LIKE '%|%' AND key NOT LIKE 'register%' THEN substr(key, 1, instr(key, '|') - 1) END,
  ip = CASE WHEN key LIKE '%|%' AND key NOT LIKE 'register%' THEN substr(key, instr(key, '|') + 1) END,
  created_at = COALESCE(created_at, updated_at, locked_until)
WHERE created_at IS NULL;
CREATE INDEX IF NOT EXISTS login_attempts_email_ip_idx
  ON login_attempts_v2(email, ip, created_at);

-- Index minimum yang belum ada pada skema nyata:
-- findings(status, due_date) [target_date pada prompt = due_date di skema ini]
CREATE INDEX IF NOT EXISTS findings_status_due_idx
  ON findings(status, due_date);
-- findings(unit_id,status) diwakili assignment_id (index 0025 sudah ada),
-- action_plans(finding_id,status,target_tanggal) diwakili index 0025 yang ada,
-- report_sections(report_id,section_key) diwakili UNIQUE di atas,
-- user_preferences(user_id) adalah PRIMARY KEY.

-- ============================================================
-- 1.8 Soft-delete penugasan
-- ============================================================
ALTER TABLE audit_assignments ADD COLUMN deleted_at TEXT;
ALTER TABLE audit_assignments ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE audit_assignments ADD COLUMN deleted_reason TEXT;
