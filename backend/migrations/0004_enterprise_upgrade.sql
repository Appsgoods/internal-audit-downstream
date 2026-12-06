PRAGMA foreign_keys = ON;

ALTER TABLE findings ADD COLUMN no_laporan TEXT;
ALTER TABLE findings ADD COLUMN periode TEXT;
ALTER TABLE findings ADD COLUMN nama_pt TEXT;
ALTER TABLE findings ADD COLUMN tipe_risiko TEXT;
ALTER TABLE findings ADD COLUMN nilai_temuan REAL DEFAULT 0;
ALTER TABLE findings ADD COLUMN action_plan TEXT;

CREATE TABLE master_pt (
  id TEXT PRIMARY KEY,
  nama TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  user_nama TEXT,
  user_role TEXT,
  action TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL
);