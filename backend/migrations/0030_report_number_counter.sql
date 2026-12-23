-- Fase 3: counter nomor laporan unik (satu nomor untuk satu laporan).
CREATE TABLE IF NOT EXISTS report_number_counters (
  prefix TEXT PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
