import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { getBrandingSettings } from "../lib/branding";
import { SIGNATURE_DOC_TYPE_LABELS, buildDocumentHashInput, isSignatureDocType, sha256Hex } from "../lib/signatures";

// Verifikasi publik dokumen bertanda tangan lewat token QR. Tidak
// mengembalikan isi dokumen atau data pribadi selain nama & jabatan
// penandatangan yang memang tercantum pada dokumen.
const app = new Hono<Env>();

app.get("/:token", async (c) => {
  const token = c.req.param("token");
  if (!/^[0-9a-f]{32,96}$/i.test(token)) return c.json({ valid: false, message: "Token verifikasi tidak valid" }, 400);
  const doc = await c.env.DB.prepare(
    `SELECT id, doc_type, title, content, version, created_by, created_at, status, document_hash, locked_at
     FROM signature_documents WHERE verify_token = ?`
  ).bind(token).first<any>();
  if (!doc || doc.status !== "signed_all" || !doc.document_hash) {
    return c.json({ valid: false, message: "Dokumen tidak ditemukan atau belum ditandatangani lengkap" }, 404);
  }
  const signers = await c.env.DB.prepare(
    `SELECT s.user_id, s.jabatan, s.sign_order, s.status, s.signed_at, s.signature_version, u.nama AS user_nama
     FROM signature_signers s JOIN users u ON u.id = s.user_id
     WHERE s.document_id = ? ORDER BY s.sign_order ASC`
  ).bind(doc.id).all<any>();
  const signerRows = signers.results ?? [];
  const recomputed = await sha256Hex(buildDocumentHashInput(doc, signerRows));
  const branding = await getBrandingSettings(c.env.DB);
  const docType = String(doc.doc_type);
  return c.json({
    valid: true,
    hash_valid: recomputed === doc.document_hash,
    company_name: branding.company_name,
    app_name: branding.app_name,
    document: {
      id: doc.id,
      doc_type: docType,
      doc_type_label: isSignatureDocType(docType) ? SIGNATURE_DOC_TYPE_LABELS[docType] : docType,
      title: doc.title,
      version: doc.version,
      locked_at: doc.locked_at,
      document_hash: doc.document_hash,
    },
    signers: signerRows.map((s) => ({
      nama: s.user_nama,
      jabatan: s.jabatan,
      urutan: s.sign_order,
      status: s.status,
      signed_at: s.signed_at,
    })),
  });
});

export default app;
