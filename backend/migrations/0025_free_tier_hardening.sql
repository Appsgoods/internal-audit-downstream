-- Free-tier hardening: agregasi dashboard pra-hitung, timestamp untuk
-- pembersihan login_attempts, penyimpanan snapshot versi temuan di R2, dan
-- tiga index komposit yang benar-benar dipakai query (bukan index berlebihan).

-- Satu baris ringkasan per dunia data: 'global:0' (asli) dan 'global:1' (demo).
-- Diperbarui pada batch mutasi yang sama dan direkonsiliasi cron harian.
CREATE TABLE IF NOT EXISTS dashboard_stats (
  scope TEXT PRIMARY KEY,
  total_findings INTEGER NOT NULL DEFAULT 0,
  open_findings INTEGER NOT NULL DEFAULT 0,
  in_progress_findings INTEGER NOT NULL DEFAULT 0,
  waiting_verification INTEGER NOT NULL DEFAULT 0,
  need_revision INTEGER NOT NULL DEFAULT 0,
  closed_findings INTEGER NOT NULL DEFAULT 0,
  overdue_plans INTEGER NOT NULL DEFAULT 0,
  waiting_plans INTEGER NOT NULL DEFAULT 0,
  prioritas_tinggi INTEGER NOT NULL DEFAULT 0,
  prioritas_sedang INTEGER NOT NULL DEFAULT 0,
  prioritas_rendah INTEGER NOT NULL DEFAULT 0,
  last_updated TEXT NOT NULL
);

-- login_attempts_v2 sebelumnya tidak punya waktu; tanpa kolom ini baris
-- percobaan lama tidak bisa dipangkas dengan aman.
ALTER TABLE login_attempts_v2 ADD COLUMN updated_at TEXT;

-- Snapshot versi temuan dipindah ke R2 (metadata tetap di D1) agar baris D1
-- tidak membengkak seiring jumlah versi.
ALTER TABLE finding_versions ADD COLUMN snapshot_r2_key TEXT;

-- Padanan index yang diminta pada skema nyata:
-- findings(status, target_date) -> target tanggal ada di action_plans.
CREATE INDEX IF NOT EXISTS action_plans_finding_status_due_idx
  ON action_plans(finding_id, status, target_tanggal);
-- findings(unit_id, status) -> unit kerja direpresentasikan assignment_id.
CREATE INDEX IF NOT EXISTS findings_assignment_status_idx
  ON findings(assignment_id, status);
-- audit_logs(entity_type, entity_id, created_at) -> entity temuan = finding_id.
CREATE INDEX IF NOT EXISTS audit_logs_finding_created_idx
  ON audit_logs(finding_id, created_at);

CREATE INDEX IF NOT EXISTS login_attempts_updated_idx
  ON login_attempts_v2(updated_at);
