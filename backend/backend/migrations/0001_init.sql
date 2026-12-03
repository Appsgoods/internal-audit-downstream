-- Skema awal Internal Audit - Downstream (Langkah 1)
-- Tidak ada seed dummy. Tabel dibuat kosong.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('Admin', 'Auditor', 'PIC')),
  departemen TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_is_active ON users(is_active);

CREATE TABLE findings (
  id TEXT PRIMARY KEY,
  nomor TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  deskripsi TEXT,
  faktor_penyebab TEXT,
  indikasi_risiko TEXT,
  rekomendasi TEXT,
  prioritas TEXT NOT NULL DEFAULT 'Sedang' CHECK(prioritas IN ('Tinggi', 'Sedang', 'Rendah')),
  status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'In Progress', 'Menunggu Verifikasi', 'Perlu Perbaikan', 'Closed')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE INDEX idx_findings_status ON findings(status);
CREATE INDEX idx_findings_created_by ON findings(created_by);
CREATE INDEX idx_findings_created_at ON findings(created_at);
CREATE INDEX idx_findings_prioritas ON findings(prioritas);

CREATE TABLE action_plans (
  id TEXT PRIMARY KEY,
  finding_id TEXT NOT NULL,
  tindakan TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT 'Korektif' CHECK(jenis IN ('Korektif', 'Preventif')),
  pic_id TEXT NOT NULL,
  target_tanggal TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Belum Jalan' CHECK(status IN ('Belum Jalan', 'Jalan', 'Selesai', 'Terverifikasi', 'Perlu Perbaikan')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (finding_id) REFERENCES findings(id) ON DELETE CASCADE,
  FOREIGN KEY (pic_id) REFERENCES users(id)
);

CREATE INDEX idx_action_plans_pic_id ON action_plans(pic_id);
CREATE INDEX idx_action_plans_finding_id ON action_plans(finding_id);
CREATE INDEX idx_action_plans_status ON action_plans(status);
CREATE INDEX idx_action_plans_target_tanggal ON action_plans(target_tanggal);

CREATE TABLE action_plan_activities (
  id TEXT PRIMARY KEY,
  action_plan_id TEXT NOT NULL,
  actor_user_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (action_plan_id) REFERENCES action_plans(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
);

CREATE INDEX idx_activities_action_plan_id ON action_plan_activities(action_plan_id);
CREATE INDEX idx_activities_actor_user_id ON action_plan_activities(actor_user_id);
CREATE INDEX idx_activities_created_at ON action_plan_activities(created_at);

CREATE TABLE monthly_cutoffs (
  id TEXT PRIMARY KEY,
  period TEXT NOT NULL UNIQUE,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  cutoff_at TEXT NOT NULL,
  total_action_plans INTEGER NOT NULL DEFAULT 0,
  followed_up_count INTEGER NOT NULL DEFAULT 0,
  not_followed_up_count INTEGER NOT NULL DEFAULT 0,
  on_progress_count INTEGER NOT NULL DEFAULT 0,
  verified_in_period_count INTEGER NOT NULL DEFAULT 0,
  total_findings INTEGER NOT NULL DEFAULT 0,
  generated_at TEXT,
  generation_status TEXT NOT NULL DEFAULT 'Berjalan' CHECK(generation_status IN ('Berjalan', 'Final', 'Gagal'))
);

CREATE INDEX idx_monthly_cutoffs_period ON monthly_cutoffs(period);
CREATE INDEX idx_monthly_cutoffs_status ON monthly_cutoffs(generation_status);

CREATE TABLE monthly_cutoff_items (
  id TEXT PRIMARY KEY,
  monthly_cutoff_id TEXT NOT NULL,
  action_plan_id TEXT NOT NULL,
  finding_id TEXT NOT NULL,
  pic_id TEXT NOT NULL,
  followup_flag TEXT NOT NULL CHECK(followup_flag IN ('Sudah', 'Belum')),
  status_at_cutoff TEXT NOT NULL,
  is_on_progress INTEGER NOT NULL DEFAULT 1,
  latest_pic_activity_at TEXT,
  verified_at TEXT,
  FOREIGN KEY (monthly_cutoff_id) REFERENCES monthly_cutoffs(id) ON DELETE CASCADE,
  FOREIGN KEY (action_plan_id) REFERENCES action_plans(id),
  FOREIGN KEY (finding_id) REFERENCES findings(id),
  FOREIGN KEY (pic_id) REFERENCES users(id),
  UNIQUE(monthly_cutoff_id, action_plan_id)
);

CREATE INDEX idx_cutoff_items_monthly_cutoff_id ON monthly_cutoff_items(monthly_cutoff_id);
CREATE INDEX idx_cutoff_items_pic_id ON monthly_cutoff_items(pic_id);

CREATE TABLE login_attempts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_login_attempts_email_time ON login_attempts(email, attempted_at);
