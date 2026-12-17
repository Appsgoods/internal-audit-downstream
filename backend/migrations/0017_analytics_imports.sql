-- Langkah 3: hasil import analitik red-flag. Baris Excel/CSV yang masuk
-- dianalisis di Worker (lembur janggal, AR overdue, selisih persediaan,
-- penjualan tidak wajar) dan hasilnya disimpan sebagai JSON agar bisa
-- ditinjau ulang / dijadikan temuan tanpa mengunggah berkas lagi.
CREATE TABLE analytics_imports (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  dataset_type TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  flagged_count INTEGER NOT NULL,
  result_json TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX analytics_imports_created_idx ON analytics_imports(created_at DESC);
