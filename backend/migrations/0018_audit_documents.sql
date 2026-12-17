-- Langkah perbaikan P1: arsip dokumen audit yang dihasilkan aplikasi
-- (Berita Acara dan Laporan Hasil Audit) agar tidak hilang saat refresh
-- dan dapat dicetak ulang kapan pun. Isi disimpan sebagai teks siap cetak.
CREATE TABLE audit_documents (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('berita_acara', 'lha')),
  title TEXT NOT NULL,
  assignment_id TEXT REFERENCES audit_assignments(id),
  content TEXT NOT NULL,
  meta_json TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX audit_documents_type_idx ON audit_documents(doc_type, created_at DESC);
CREATE INDEX audit_documents_assignment_idx ON audit_documents(assignment_id);
