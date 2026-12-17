-- Modul Tanda Tangan Online Internal.
-- Tanda tangan tiap pengguna disimpan privat di R2 (bucket bukti) dengan
-- PIN ter-hash; dokumen yang ditandatangani menyimpan SNAPSHOT tanda tangan
-- agar dokumen lama tidak berubah bila pengguna mengganti tanda tangannya.
CREATE TABLE user_signatures (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  version TEXT NOT NULL,
  pin_hash TEXT,
  pin_failed INTEGER NOT NULL DEFAULT 0,
  pin_locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE signature_documents (
  id TEXT PRIMARY KEY,
  doc_type TEXT NOT NULL, -- surat_tugas | berita_acara | tanggapan_manajemen | lha
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  assignment_id TEXT REFERENCES audit_assignments(id),
  template_id TEXT REFERENCES audit_templates(id),
  status TEXT NOT NULL DEFAULT 'in_progress', -- in_progress | signed_all | rejected | superseded
  version INTEGER NOT NULL DEFAULT 1,
  parent_id TEXT REFERENCES signature_documents(id),
  document_hash TEXT,
  verify_token TEXT UNIQUE,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  locked_at TEXT
);
CREATE INDEX signature_documents_status_idx ON signature_documents(status, created_at DESC);
CREATE INDEX signature_documents_parent_idx ON signature_documents(parent_id);

CREATE TABLE signature_signers (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES signature_documents(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  jabatan TEXT,
  sign_order INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending | signed | rejected | skipped
  reject_reason TEXT,
  signed_at TEXT,
  device TEXT,
  ip TEXT,
  signature_key TEXT, -- snapshot privat di R2 saat menandatangani
  signature_version TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX signature_signers_doc_user_idx ON signature_signers(document_id, user_id);
CREATE INDEX signature_signers_doc_order_idx ON signature_signers(document_id, sign_order);
CREATE INDEX signature_signers_user_idx ON signature_signers(user_id, status);

CREATE TABLE signature_events (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES signature_documents(id),
  signer_id TEXT REFERENCES signature_signers(id),
  user_id TEXT REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT,
  device TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX signature_events_doc_idx ON signature_events(document_id, created_at);

-- Slot penandatangan (urutan + jabatan) yang dapat diedit Admin pada template.
ALTER TABLE audit_templates ADD COLUMN signers_json TEXT;
