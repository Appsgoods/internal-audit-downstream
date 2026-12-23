import { Hono, type Context } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { writeLog } from "../lib/audit";
import { createNotification } from "../lib/notifications";
import { canAccessCreatorWorld, demoFlag } from "../lib/demo-scope";
import { canonicalRole, isAdminSystem, resolveActing } from "../lib/access-control";
import { getWorkflowRules } from "../lib/workflow-rules";
import { isSignatureSlot, signerKeyFor, slotForOrder, slotRank } from "../lib/document-signatures";
import {
  isSignatureEntityType,
  isSignatureMethod,
  SIGNATURE_ENTITY_LABELS,
  signatureStatement,
} from "../lib/document-signatures";
import { getSafeUploadExtension, validateUploadFileName, validateUploadSignature } from "../lib/validation";
import {
  ALLOWED_SIGNATURE_IMAGE_TYPES,
  MAX_DOCUMENT_SIGNERS,
  MAX_SIGNATURE_BYTES,
  SIGNATURE_DOC_TYPE_LABELS,
  buildDocumentHashInput,
  generateVerifyToken,
  isSignatureDocType,
  sanitizeTemplateSigners,
  sha256Hex,
  summarizeDevice,
  validatePin,
} from "../lib/signatures";

const app = new Hono<Env>();
const writeRoles = allow("Admin", "Auditor");

// Admin Sistem tidak boleh TTD/kelola signer; tanda tangan pribadi di profil tetap boleh.
app.use("*", async (c, next) => {
  const user = c.get("user");
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  await next();
});

const PIN_MAX_FAILED = 5;
const PIN_LOCK_MINUTES = 15;

type DocRow = {
  id: string;
  doc_type: string;
  title: string;
  content: string;
  assignment_id: string | null;
  template_id: string | null;
  status: string;
  version: number;
  parent_id: string | null;
  document_hash: string | null;
  verify_token: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
  creator_is_demo?: number | null;
};

type SignerRow = {
  id: string;
  document_id: string;
  user_id: string;
  jabatan: string | null;
  sign_order: number;
  status: string;
  reject_reason: string | null;
  signed_at: string | null;
  device: string | null;
  ip: string | null;
  signature_key: string | null;
  signature_version: string | null;
  user_nama?: string;
  user_email?: string;
};

function device(c: any): string {
  return summarizeDevice(c.req.header("user-agent"));
}

function ip(c: any): string {
  return c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "tidak diketahui";
}

async function recordEvent(
  db: D1Database,
  docId: string,
  user: { id: string; nama: string; role: string },
  action: string,
  detail: string,
  opts: { signerId?: string | null; device?: string; ip?: string } = {}
) {
  const now = new Date().toISOString();
  await db.prepare(
    "INSERT INTO signature_events (id, document_id, signer_id, user_id, action, detail, device, ip, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(crypto.randomUUID(), docId, opts.signerId ?? null, user.id, action, detail.slice(0, 2000), opts.device ?? null, opts.ip ?? null, now).run();
  await writeLog(db, user, `SIGNATURE_${action}`, detail, null);
}

async function loadDocument(db: D1Database, id: string): Promise<DocRow | null> {
  return db.prepare(
    `SELECT d.*, u.is_demo AS creator_is_demo
     FROM signature_documents d LEFT JOIN users u ON u.id = d.created_by
     WHERE d.id = ? AND d.deleted_at IS NULL`
  ).bind(id).first<DocRow>();
}

async function loadSigners(db: D1Database, docId: string): Promise<SignerRow[]> {
  const rows = await db.prepare(
    `SELECT s.*, u.nama AS user_nama, u.email AS user_email
     FROM signature_signers s JOIN users u ON u.id = s.user_id
     WHERE s.document_id = ? ORDER BY s.sign_order ASC`
  ).bind(docId).all<SignerRow>();
  return rows.results ?? [];
}

async function canAccessDocument(
  db: D1Database,
  user: { id: string; role: string; access_mode?: string; is_demo?: number },
  doc: DocRow
): Promise<boolean> {
  // Dokumen tanda tangan hidup di dunia pembuatnya. Admin asli boleh
  // mengelola dokumen demo, akun demo tidak pernah melihat dokumen asli.
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return false;
  if (user.role === "Admin") return true;
  if (user.role === "Auditor") return true; // Auditor & Manajemen boleh membaca dokumen
  if (doc.created_by === user.id) return true;
  const signer = await db.prepare("SELECT id FROM signature_signers WHERE document_id = ? AND user_id = ? LIMIT 1")
    .bind(doc.id, user.id).first();
  return Boolean(signer);
}

async function notifyUser(db: D1Database, userId: string, type: string, title: string, message: string) {
  await createNotification(db, { userId, type, title, message, link: "/tanda-tangan" });
}

// --- Tanda tangan pribadi -------------------------------------------------

app.get("/me", async (c) => {
  const user = c.get("user");
  const row = await c.env.DB.prepare(
    "SELECT user_id, content_type, size_bytes, version, pin_hash IS NOT NULL AS has_pin, updated_at FROM user_signatures WHERE user_id = ?"
  ).bind(user.id).first<{ has_pin: number; updated_at: string; content_type: string }>();
  return c.json({
    data: {
      has_signature: Boolean(row),
      has_pin: Boolean(row?.has_pin),
      updated_at: row?.updated_at ?? null,
      content_type: row?.content_type ?? null,
    },
  });
});

// Unggah/gambar ulang tanda tangan sendiri (canvas atau PNG transparan).
app.put("/me/signature", async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas tanda tangan wajib diisi" }, 400);
  if (!(ALLOWED_SIGNATURE_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return c.json({ message: "Tanda tangan hanya menerima gambar PNG atau WebP (latar transparan)" }, 400);
  }
  if (!file.size || file.size > MAX_SIGNATURE_BYTES) {
    return c.json({ message: "Ukuran tanda tangan maksimal 1MB" }, 400);
  }
  const nameError = validateUploadFileName(file.name, file.type);
  if (nameError) return c.json({ message: nameError }, 400);
  const signatureError = await validateUploadSignature(file, file.type);
  if (signatureError) return c.json({ message: signatureError }, 400);

  const previous = await c.env.DB.prepare("SELECT r2_key FROM user_signatures WHERE user_id = ?")
    .bind(user.id).first<{ r2_key: string }>();
  const ext = getSafeUploadExtension(file.type, file.name);
  const r2Key = `signatures/${user.id}/${crypto.randomUUID()}.${ext}`;
  await c.env.EVIDENCE_BUCKET.put(r2Key, file.stream(), { httpMetadata: { contentType: file.type } });
  const now = new Date().toISOString();
  const version = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO user_signatures (user_id, r2_key, content_type, size_bytes, version, pin_hash, pin_failed, pin_locked_until, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET r2_key = excluded.r2_key, content_type = excluded.content_type,
         size_bytes = excluded.size_bytes, version = excluded.version, updated_at = excluded.updated_at`
    ).bind(user.id, r2Key, file.type, file.size, version, now, now).run();
  } catch (error) {
    await c.env.EVIDENCE_BUCKET.delete(r2Key).catch(() => undefined);
    throw error;
  }
  if (previous?.r2_key && previous.r2_key !== r2Key) {
    await c.env.EVIDENCE_BUCKET.delete(previous.r2_key).catch((error) => console.error("Old signature delete failed:", error));
  }
  await writeLog(c.env.DB, user, "SIGNATURE_PROFILE_UPDATED", "Memperbarui tanda tangan pribadi (digambar/unggah sendiri)");
  return c.json({ message: "Tanda tangan berhasil disimpan. Jangan lupa atur PIN tanda tangan." });
});

app.delete("/me/signature", async (c) => {
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT r2_key FROM user_signatures WHERE user_id = ?")
    .bind(user.id).first<{ r2_key: string }>();
  if (!row) return c.json({ message: "Tanda tangan belum diatur" });
  await c.env.DB.prepare("DELETE FROM user_signatures WHERE user_id = ?").bind(user.id).run();
  await c.env.EVIDENCE_BUCKET.delete(row.r2_key).catch((error) => console.error("Signature delete failed:", error));
  await writeLog(c.env.DB, user, "SIGNATURE_PROFILE_DELETED", "Menghapus tanda tangan & PIN pribadi");
  return c.json({ message: "Tanda tangan dan PIN dihapus. Dokumen yang sudah ditandatangani tidak berubah (snapshot)." });
});

// Hanya pemilik yang bisa mengambil berkas tanda tangannya sendiri.
app.get("/me/image", async (c) => {
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT r2_key, content_type FROM user_signatures WHERE user_id = ?")
    .bind(user.id).first<{ r2_key: string; content_type: string }>();
  if (!row) return c.json({ message: "Tanda tangan belum diatur" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(row.r2_key);
  if (!object) return c.json({ message: "Berkas tanda tangan tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": row.content_type,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// PIN tanda tangan: wajib PIN lama bila sudah ada (mencegah pengambilalihan sesi).
app.put("/me/pin", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const pin = String(body.pin ?? "");
  const currentPin = body.current_pin !== undefined ? String(body.current_pin) : null;
  const pinError = validatePin(pin);
  if (pinError) return c.json({ message: pinError }, 400);
  const row = await c.env.DB.prepare("SELECT pin_hash FROM user_signatures WHERE user_id = ?")
    .bind(user.id).first<{ pin_hash: string | null }>();
  if (!row) return c.json({ message: "Atur tanda tangan terlebih dahulu sebelum membuat PIN" }, 400);
  if (row.pin_hash) {
    if (!currentPin) return c.json({ message: "PIN lama wajib diisi untuk mengganti PIN" }, 400);
    if (!(await verifyPassword(currentPin, row.pin_hash))) {
      return c.json({ message: "PIN lama salah" }, 403);
    }
  }
  const hash = await hashPassword(pin);
  await c.env.DB.prepare("UPDATE user_signatures SET pin_hash = ?, pin_failed = 0, pin_locked_until = NULL, updated_at = ? WHERE user_id = ?")
    .bind(hash, new Date().toISOString(), user.id).run();
  await writeLog(c.env.DB, user, "SIGNATURE_PIN_SET", row.pin_hash ? "Mengganti PIN tanda tangan" : "Membuat PIN tanda tangan");
  return c.json({ message: row.pin_hash ? "PIN tanda tangan berhasil diganti" : "PIN tanda tangan berhasil dibuat" });
});

// --- Dokumen tanda tangan -------------------------------------------------

// Kandidat penandatangan (Admin/Auditor yang membuat dokumen).
app.get("/signers-candidates", writeRoles, async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT id, nama, email, role, departemen, jabatan, access_mode, job_level FROM users
     WHERE is_active = 1 AND is_demo = ? ORDER BY nama ASC LIMIT 500`
  ).bind(demoFlag(user)).all();
  return c.json({ data: rows.results });
});

app.get("/documents", async (c) => {
  const user = c.get("user");
  const isPic = user.role === "PIC";
  const where: string[] = [];
  if (isPic) where.push("EXISTS (SELECT 1 FROM signature_signers s2 WHERE s2.document_id = d.id AND s2.user_id = ?)");
  // Dokumen global dipisah per dunia: akun demo hanya dokumen demo, akun asli
  // hanya dokumen asli (dokumen lama tanpa pembuat dianggap asli).
  where.push(demoFlag(user) === 1 ? "u.is_demo = 1" : "(u.is_demo IS NULL OR u.is_demo = 0)");
  const sql = `SELECT d.*, u.nama AS created_by_nama,
      (SELECT COUNT(*) FROM signature_signers s WHERE s.document_id = d.id) AS signer_total,
      (SELECT COUNT(*) FROM signature_signers s WHERE s.document_id = d.id AND s.status = 'signed') AS signer_signed,
      (SELECT s.status FROM signature_signers s WHERE s.document_id = d.id AND s.user_id = ?) AS my_status,
      (SELECT s.sign_order FROM signature_signers s WHERE s.document_id = d.id AND s.user_id = ?) AS my_order,
      (SELECT MIN(s.sign_order) FROM signature_signers s WHERE s.document_id = d.id AND s.status = 'pending') AS next_order
    FROM signature_documents d LEFT JOIN users u ON u.id = d.created_by
    WHERE ${where.join(" AND ")} AND d.deleted_at IS NULL
    ORDER BY d.created_at DESC LIMIT 300`;
  const binds = isPic ? [user.id, user.id, user.id] : [user.id, user.id];
  const rows = await c.env.DB.prepare(sql).bind(...binds).all<any>();
  const data = (rows.results ?? []).map((row) => ({
    ...row,
    my_turn: row.my_status === "pending" && row.my_order === row.next_order,
  }));
  return c.json({ data });
});

app.get("/documents/:id", async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  if (!(await canAccessDocument(c.env.DB, user, doc))) return c.json({ message: "Akses ditolak" }, 403);
  const signers = await loadSigners(c.env.DB, doc.id);
  const mySigner = signers.find((s) => s.user_id === user.id) ?? null;
  const nextOrder = Math.min(...signers.filter((s) => s.status === "pending").map((s) => s.sign_order), Infinity);
  const events = user.role === "Admin" || doc.created_by === user.id
    ? (await c.env.DB.prepare(
        `SELECT e.*, u.nama AS user_nama FROM signature_events e LEFT JOIN users u ON u.id = e.user_id
         WHERE e.document_id = ? ORDER BY e.created_at DESC LIMIT 100`
      ).bind(doc.id).all()).results ?? []
    : [];
  return c.json({
    data: {
      ...doc,
      signers,
      events,
      my_signer: mySigner,
      my_turn: Boolean(mySigner && mySigner.status === "pending" && mySigner.sign_order === nextOrder),
    },
  });
});

type SignerInput = { user_id: string; jabatan?: string | null };

async function validateSigners(
  db: D1Database,
  input: unknown,
  actor: { is_demo?: number }
): Promise<{ signers: Array<{ user_id: string; jabatan: string | null }>; errors: string[] }> {
  const errors: string[] = [];
  const raw: unknown[] = Array.isArray(input) ? input : [];
  if (!raw.length) errors.push("Minimal satu penandatangan wajib dipilih");
  if (raw.length > MAX_DOCUMENT_SIGNERS) errors.push(`Maksimal ${MAX_DOCUMENT_SIGNERS} penandatangan`);
  const seen = new Set<string>();
  const signers: Array<{ user_id: string; jabatan: string | null }> = [];
  for (const item of raw) {
    const s = (item ?? {}) as SignerInput;
    const userId = String(s.user_id || "").trim();
    if (!userId || seen.has(userId)) {
      errors.push("Penandatangan harus diisi dan tidak boleh duplikat");
      continue;
    }
    seen.add(userId);
    const jabatan = s.jabatan ? String(s.jabatan).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) : null;
    const exists = await db.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?")
      .bind(userId, demoFlag(actor)).first();
    if (!exists) errors.push("Salah satu penandatangan tidak ditemukan atau tidak aktif");
    signers.push({ user_id: userId, jabatan: jabatan || null });
  }
  return { signers, errors };
}

app.post("/documents", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const docType = String(body.doc_type || "");
  if (!isSignatureDocType(docType)) return c.json({ message: "Jenis dokumen tidak valid" }, 400);
  const title = String(body.title || "").trim().slice(0, 250);
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!title) return c.json({ message: "Judul dokumen wajib diisi" }, 400);
  if (!content) return c.json({ message: "Isi dokumen wajib diisi" }, 400);
  if (content.length > 200000) return c.json({ message: "Isi dokumen terlalu panjang" }, 400);
  const assignmentId = body.assignment_id ? String(body.assignment_id) : null;
  if (assignmentId) {
    const assignment = await c.env.DB.prepare("SELECT id FROM audit_assignments WHERE id = ?").bind(assignmentId).first();
    if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 400);
  }
  const templateId = body.template_id ? String(body.template_id) : null;
  if (templateId) {
    const template = await c.env.DB.prepare("SELECT id FROM audit_templates WHERE id = ?").bind(templateId).first();
    if (!template) return c.json({ message: "Template tidak ditemukan" }, 400);
  }
  const { signers, errors } = await validateSigners(c.env.DB, body.signers, user);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO signature_documents (id, doc_type, title, content, assignment_id, template_id, status, version, parent_id, document_hash, verify_token, created_by, created_at, updated_at, locked_at)
       VALUES (?, ?, ?, ?, ?, ?, 'in_progress', 1, NULL, NULL, NULL, ?, ?, ?, NULL)`
    ).bind(id, docType, title, content, assignmentId, templateId, user.id, now, now),
    ...signers.map((s, idx) =>
      c.env.DB.prepare(
        "INSERT INTO signature_signers (id, document_id, user_id, jabatan, sign_order, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
      ).bind(crypto.randomUUID(), id, s.user_id, s.jabatan, idx + 1, now)
    ),
  ]);
  await recordEvent(c.env.DB, id, user, "DOCUMENT_CREATED",
    `Membuat dokumen tanda tangan ${SIGNATURE_DOC_TYPE_LABELS[docType]}: ${title} (${signers.length} penandatangan)`,
    { device: device(c), ip: ip(c) });
  await notifyUser(c.env.DB, signers[0].user_id, "SIGNATURE_REQUEST", "Menunggu tanda tangan Anda",
    `${title} (${SIGNATURE_DOC_TYPE_LABELS[docType]}) menunggu tanda tangan Anda.`);
  return c.json({ id, message: "Dokumen tanda tangan dibuat dan penandatangan pertama dinotifikasi" }, 201);
});

app.put("/documents/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  if (!(await canAccessDocument(c.env.DB, user, doc))) return c.json({ message: "Akses ditolak" }, 403);
  if (doc.status !== "in_progress") return c.json({ message: "Dokumen yang sudah final/revisi tidak dapat diubah. Buat versi baru." }, 409);
  const anySigned = await c.env.DB.prepare(
    "SELECT id FROM signature_signers WHERE document_id = ? AND status != 'pending' LIMIT 1"
  ).bind(doc.id).first();
  if (anySigned) return c.json({ message: "Sudah ada tanda tangan/tolak; buat versi baru untuk revisi." }, 409);

  const body = await c.req.json<any>().catch(() => ({}));
  const title = String(body.title || doc.title).trim().slice(0, 250);
  const content = typeof body.content === "string" && body.content.trim() ? body.content.trim() : doc.content;
  if (!title || !content) return c.json({ message: "Judul dan isi dokumen wajib diisi" }, 400);
  if (content.length > 200000) return c.json({ message: "Isi dokumen terlalu panjang" }, 400);
  const { signers, errors } = await validateSigners(c.env.DB, body.signers ?? [], user);
  if (body.signers === undefined) {
    const existingSigners = await loadSigners(c.env.DB, doc.id);
    if (!existingSigners.length) return c.json({ message: "Minimal satu penandatangan" }, 400);
    await c.env.DB.prepare("UPDATE signature_documents SET title = ?, content = ?, updated_at = ? WHERE id = ?")
      .bind(title, content, new Date().toISOString(), doc.id).run();
  } else {
    if (errors.length) return c.json({ message: errors.join("; ") }, 400);
    const now = new Date().toISOString();
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM signature_signers WHERE document_id = ?").bind(doc.id),
      c.env.DB.prepare("UPDATE signature_documents SET title = ?, content = ?, updated_at = ? WHERE id = ?").bind(title, content, now, doc.id),
      ...signers.map((s, idx) =>
        c.env.DB.prepare(
          "INSERT INTO signature_signers (id, document_id, user_id, jabatan, sign_order, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
        ).bind(crypto.randomUUID(), doc.id, s.user_id, s.jabatan, idx + 1, now)
      ),
    ]);
  }
  await recordEvent(c.env.DB, doc.id, user, "DOCUMENT_UPDATED", `Memperbarui dokumen tanda tangan: ${title}`, { device: device(c), ip: ip(c) });
  return c.json({ message: "Dokumen tanda tangan diperbarui" });
});

app.delete("/documents/:id", allow("Admin"), async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  // Soft-delete: dokumen, TTD, dan snapshot R2 tetap tersimpan untuk retensi.
  const body = await c.req.json<any>().catch(() => ({}));
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  await c.env.DB.prepare(
    "UPDATE signature_documents SET deleted_at = ?, deleted_by = ?, deleted_reason = ?, updated_at = ? WHERE id = ?"
  ).bind(new Date().toISOString(), user.id, reason || null, new Date().toISOString(), doc.id).run();
  await writeLog(c.env.DB, user, "SIGNATURE_DOCUMENT_ARCHIVED",
    `Mengarsipkan dokumen tanda tangan: ${doc.title} (${doc.status})${reason ? ` — alasan: ${reason}` : ""}`);
  return c.json({ message: "Dokumen tanda tangan diarsipkan (data TTD tetap tersimpan)" });
});

// Menandatangani: hanya penandatangan yang sedang giliran, PIN diverifikasi
// terhadap hash milik pengguna sendiri (Admin tidak bisa mewakili orang lain).
app.post("/documents/:id/sign", async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  if (doc.status !== "in_progress") return c.json({ message: "Dokumen sudah dikunci atau ditolak. Buat versi baru untuk revisi." }, 409);
  const signers = await loadSigners(c.env.DB, doc.id);
  const mine = signers.find((s) => s.user_id === user.id);
  if (!mine) return c.json({ message: "Anda bukan penandatangan dokumen ini" }, 403);
  if (mine.status !== "pending") return c.json({ message: `Status tanda tangan Anda sudah '${mine.status}'` }, 409);
  const nextOrder = Math.min(...signers.filter((s) => s.status === "pending").map((s) => s.sign_order), Infinity);
  if (mine.sign_order !== nextOrder) return c.json({ message: "Bukan giliran Anda. Menunggu penandatangan sebelumnya." }, 409);

  const body = await c.req.json<any>().catch(() => ({}));
  const pin = String(body.pin ?? "");
  const pinError = validatePin(pin);
  if (pinError) return c.json({ message: pinError }, 400);

  const sig = await c.env.DB.prepare("SELECT * FROM user_signatures WHERE user_id = ?")
    .bind(user.id).first<{ r2_key: string; content_type: string; version: string; pin_hash: string | null; pin_failed: number; pin_locked_until: string | null }>();
  if (!sig) return c.json({ message: "Atur tanda tangan dan PIN di profil terlebih dahulu" }, 400);
  if (!sig.pin_hash) return c.json({ message: "Buat PIN tanda tangan di profil terlebih dahulu" }, 400);
  const now = new Date();
  if (sig.pin_locked_until && sig.pin_locked_until > now.toISOString()) {
    const minutes = Math.ceil((new Date(sig.pin_locked_until).getTime() - now.getTime()) / 60000);
    return c.json({ message: `PIN terkunci sementara. Coba lagi dalam ${minutes} menit.` }, 429);
  }
  if (!(await verifyPassword(pin, sig.pin_hash))) {
    const failed = (sig.pin_locked_until && sig.pin_locked_until <= now.toISOString() ? 0 : sig.pin_failed) + 1;
    const lockedUntil = failed >= PIN_MAX_FAILED ? new Date(now.getTime() + PIN_LOCK_MINUTES * 60000).toISOString() : null;
    await c.env.DB.prepare("UPDATE user_signatures SET pin_failed = ?, pin_locked_until = ? WHERE user_id = ?")
      .bind(failed, lockedUntil, user.id).run();
    await recordEvent(c.env.DB, doc.id, user, "SIGN_ATTEMPT_FAILED", "Percobaan tanda tangan dengan PIN salah", { signerId: mine.id, device: device(c), ip: ip(c) });
    return c.json({ message: lockedUntil ? `PIN salah ${failed}x. PIN terkunci ${PIN_LOCK_MINUTES} menit.` : "PIN tanda tangan salah" }, 401);
  }
  await c.env.DB.prepare("UPDATE user_signatures SET pin_failed = 0, pin_locked_until = NULL WHERE user_id = ?")
    .bind(user.id).run();

  // Snapshot tanda tangan: dokumen lama tetap sama walau tanda tangan di profil diganti.
  const source = await c.env.EVIDENCE_BUCKET.get(sig.r2_key);
  if (!source) return c.json({ message: "Berkas tanda tangan Anda tidak ditemukan. Unggah ulang di profil." }, 400);
  const ext = sig.content_type === "image/webp" ? "webp" : "png";
  const snapshotKey = `signed-signatures/${doc.id}/${mine.id}.${ext}`;
  await c.env.EVIDENCE_BUCKET.put(snapshotKey, source.body, { httpMetadata: { contentType: sig.content_type } });

  const dev = device(c);
  const remoteIp = ip(c);
  const signedAt = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE signature_signers SET status = 'signed', signed_at = ?, device = ?, ip = ?, signature_key = ?, signature_version = ?
     WHERE id = ?`
  ).bind(signedAt, dev, remoteIp, snapshotKey, sig.version, mine.id).run();
  await recordEvent(c.env.DB, doc.id, user, "SIGNED",
    `${user.nama} menandatangani "${doc.title}" sebagai ${mine.jabatan || "penandatangan"}`,
    { signerId: mine.id, device: dev, ip: remoteIp });

  const remaining = await c.env.DB.prepare(
    "SELECT id, user_id, jabatan, sign_order FROM signature_signers WHERE document_id = ? AND status = 'pending' ORDER BY sign_order ASC"
  ).bind(doc.id).all<{ id: string; user_id: string; jabatan: string | null; sign_order: number }>();
  if ((remaining.results ?? []).length === 0) {
    const finalSigners = await loadSigners(c.env.DB, doc.id);
    const hashInput = buildDocumentHashInput(
      doc,
      finalSigners.map((s) => ({
        user_id: s.user_id, user_nama: s.user_nama ?? "", jabatan: s.jabatan,
        sign_order: s.sign_order, status: s.status, signed_at: s.signed_at,
        signature_version: s.signature_version,
      }))
    );
    const documentHash = await sha256Hex(hashInput);
    const verifyToken = generateVerifyToken();
    await c.env.DB.prepare(
      "UPDATE signature_documents SET status = 'signed_all', document_hash = ?, verify_token = ?, locked_at = ?, updated_at = ? WHERE id = ?"
    ).bind(documentHash, verifyToken, signedAt, signedAt, doc.id).run();
    await recordEvent(c.env.DB, doc.id, user, "DOCUMENT_LOCKED",
      `Semua tanda tangan selesai. Dokumen dikunci dengan hash SHA-256 ${documentHash.slice(0, 16)}…`,
      { device: dev, ip: remoteIp });
    if (doc.created_by && doc.created_by !== user.id) {
      await notifyUser(c.env.DB, doc.created_by, "DOCUMENT_LOCKED", "Dokumen selesai ditandatangani",
        `${doc.title} telah ditandatangani lengkap dan dikunci (hash SHA-256).`);
    }
    return c.json({ message: "Tanda tangan tersimpan. Semua penandatangan selesai — dokumen dikunci.", document_hash: documentHash, verify_token: verifyToken, status: "signed_all" });
  }
  const next = (remaining.results ?? [])[0];
  await notifyUser(c.env.DB, next.user_id, "SIGNATURE_REQUEST", "Menunggu tanda tangan Anda",
    `${doc.title} menunggu tanda tangan Anda sebagai ${next.jabatan || "penandatangan"}.`);
  return c.json({ message: "Tanda tangan tersimpan. Giliran penandatangan berikutnya.", status: "in_progress" });
});

app.post("/documents/:id/reject", async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  if (doc.status !== "in_progress") return c.json({ message: "Dokumen sudah final/ditolak" }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const reason = String(body.reason || "").trim().slice(0, 1000);
  if (reason.length < 3) return c.json({ message: "Alasan penolakan wajib diisi (minimal 3 karakter)" }, 400);
  const signers = await loadSigners(c.env.DB, doc.id);
  const mine = signers.find((s) => s.user_id === user.id);
  if (!mine || mine.status !== "pending") return c.json({ message: "Anda bukan penandatangan yang sedang menunggu" }, 403);
  const nextOrder = Math.min(...signers.filter((s) => s.status === "pending").map((s) => s.sign_order), Infinity);
  if (mine.sign_order !== nextOrder) return c.json({ message: "Bukan giliran Anda untuk menolak" }, 409);
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE signature_signers SET status = 'rejected', reject_reason = ?, signed_at = ?, device = ?, ip = ? WHERE id = ?")
      .bind(reason, now, device(c), ip(c), mine.id),
    c.env.DB.prepare("UPDATE signature_documents SET status = 'rejected', updated_at = ? WHERE id = ?").bind(now, doc.id),
  ]);
  await recordEvent(c.env.DB, doc.id, user, "REJECTED", `${user.nama} menolak menandatangani "${doc.title}": ${reason}`,
    { signerId: mine.id, device: device(c), ip: ip(c) });
  if (doc.created_by && doc.created_by !== user.id) {
    await notifyUser(c.env.DB, doc.created_by, "SIGNATURE_REJECTED", "Tanda tangan ditolak",
      `${doc.title} ditolak oleh ${user.nama}. Alasan: ${reason}`);
  }
  return c.json({ message: "Penolakan tercatat. Pembuat dokumen mendapat notifikasi." });
});

// Revisi selalu versi BARU (dokumen lama tidak berubah) dan tanda tangan diulang.
app.post("/documents/:id/revise", writeRoles, async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, doc.creator_is_demo)) return c.json({ message: "Akses ditolak" }, 403);
  if (!["rejected", "signed_all"].includes(doc.status)) {
    return c.json({ message: "Revisi hanya untuk dokumen yang ditolak atau sudah lengkap. Dokumen berjalan bisa diedit selama belum ada tanda tangan." }, 409);
  }
  const oldSigners = await loadSigners(c.env.DB, doc.id);
  const body = await c.req.json<any>().catch(() => ({}));
  const title = String(body.title || doc.title).trim().slice(0, 250);
  const content = typeof body.content === "string" && body.content.trim() ? body.content.trim() : doc.content;
  const signersInput = Array.isArray(body.signers) && body.signers.length
    ? body.signers
    : oldSigners.map((s) => ({ user_id: s.user_id, jabatan: s.jabatan }));
  const { signers, errors } = await validateSigners(c.env.DB, signersInput, user);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);

  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO signature_documents (id, doc_type, title, content, assignment_id, template_id, status, version, parent_id, document_hash, verify_token, created_by, created_at, updated_at, locked_at)
       VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, NULL, NULL, ?, ?, ?, NULL)`
    ).bind(newId, doc.doc_type, title, content, doc.assignment_id, doc.template_id, doc.version + 1, doc.id, user.id, now, now),
    ...signers.map((s, idx) =>
      c.env.DB.prepare(
        "INSERT INTO signature_signers (id, document_id, user_id, jabatan, sign_order, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
      ).bind(crypto.randomUUID(), newId, s.user_id, s.jabatan, idx + 1, now)
    ),
    c.env.DB.prepare("UPDATE signature_documents SET status = CASE WHEN status = 'rejected' THEN 'superseded' ELSE status END WHERE id = ?").bind(doc.id),
  ]);
  await recordEvent(c.env.DB, newId, user, "DOCUMENT_REVISED",
    `Membuat versi ${doc.version + 1} dari "${title}" (dokumen lama ${doc.id})`,
    { device: device(c), ip: ip(c) });
  await notifyUser(c.env.DB, signers[0].user_id, "SIGNATURE_REQUEST", "Menunggu tanda tangan Anda",
    `Versi ${doc.version + 1} dari ${title} menunggu tanda tangan Anda.`);
  return c.json({ id: newId, message: `Versi ${doc.version + 1} dibuat. Semua penandatangan harus menandatangani ulang.` }, 201);
});

// Snapshot tanda tangan pada dokumen: hanya peserta dokumen & Admin pembaca.
app.get("/documents/:id/signers/:signerId/image", async (c) => {
  const user = c.get("user");
  const doc = await loadDocument(c.env.DB, c.req.param("id") ?? "");
  if (!doc) return c.json({ message: "Dokumen tidak ditemukan" }, 404);
  if (!(await canAccessDocument(c.env.DB, user, doc))) return c.json({ message: "Akses ditolak" }, 403);
  const signer = await c.env.DB.prepare("SELECT signature_key, status FROM signature_signers WHERE id = ? AND document_id = ?")
    .bind(c.req.param("signerId"), doc.id).first<{ signature_key: string | null; status: string }>();
  if (!signer || signer.status !== "signed" || !signer.signature_key) {
    return c.json({ message: "Tanda tangan belum tersedia" }, 404);
  }
  const object = await c.env.EVIDENCE_BUCKET.get(signer.signature_key);
  if (!object) return c.json({ message: "Berkas tanda tangan tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType || "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// --- TTD terpusat lintas entitas (document_signatures) --------------------

async function canReadEntitySignatures(
  db: D1Database,
  user: { id: string; role: string; is_demo?: number },
  entityType: string,
  entityId: string
): Promise<boolean> {
  if (entityType === "finding") {
    const finding = await db.prepare("SELECT is_demo, created_by FROM findings WHERE id = ?").bind(entityId)
      .first<{ is_demo: number; created_by: string }>();
    if (!finding) return false;
    if (user.role === "Admin") return true;
    if (Number(finding.is_demo) !== demoFlag(user)) return false;
    if (user.role === "Auditor") return true;
    const assigned = await db.prepare(
      "SELECT 1 FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1"
    ).bind(entityId, user.id).first();
    return Boolean(assigned);
  }
  if (user.role === "Admin" || user.role === "Auditor") return true;
  const own = await db.prepare(
    "SELECT 1 FROM document_signatures WHERE entity_type = ? AND entity_id = ? AND signer_user_id = ? LIMIT 1"
  ).bind(entityType, entityId, user.id).first();
  return Boolean(own);
}

// Halaman tujuan notifikasi TTD: langsung ke entitas terkait.
async function signatureLink(db: D1Database, entityType: string, entityId: string): Promise<string> {
  switch (entityType) {
    case "finding":
    case "verifikasi":
    case "penutupan":
      return `/findings?open=${encodeURIComponent(entityId)}`;
    case "action_plan": {
      const plan = await db.prepare("SELECT finding_id FROM action_plans WHERE id = ?").bind(entityId)
        .first<{ finding_id: string }>();
      return plan ? `/findings?open=${encodeURIComponent(plan.finding_id)}` : "/findings";
    }
    case "laporan": {
      const archived = await db.prepare("SELECT id FROM audit_documents WHERE id = ?").bind(entityId).first();
      if (archived) return `/laporan?doc=${encodeURIComponent(entityId)}`;
      return `/laporan/${encodeURIComponent(entityId)}?tab=penandatangan`;
    }
    case "berita_acara":
      return `/laporan?doc=${encodeURIComponent(entityId)}`;
    case "executive_summary":
    case "format_laporan":
      return "/report-format";
    case "perencanaan":
      return "/perencanaan";
    case "penugasan":
      return "/penugasan";
    default:
      return "/tanda-tangan";
  }
}

async function entityCreatorId(db: D1Database, entityType: string, entityId: string): Promise<string | null> {
  if (["finding", "verifikasi", "penutupan"].includes(entityType)) {
    const row = await db.prepare("SELECT created_by FROM findings WHERE id = ?").bind(entityId).first<{ created_by: string }>();
    return row?.created_by ?? null;
  }
  if (entityType === "action_plan") {
    const row = await db.prepare(
      "SELECT f.created_by FROM action_plans ap JOIN findings f ON f.id = ap.finding_id WHERE ap.id = ?"
    ).bind(entityId).first<{ created_by: string }>();
    return row?.created_by ?? null;
  }
  if (["laporan", "berita_acara", "executive_summary", "format_laporan"].includes(entityType)) {
    const row = await db.prepare("SELECT created_by FROM audit_reports WHERE id = ?").bind(entityId).first<{ created_by: string }>();
    if (row) return row.created_by ?? null;
    const doc = await db.prepare("SELECT created_by FROM audit_documents WHERE id = ?").bind(entityId).first<{ created_by: string }>();
    return doc?.created_by ?? null;
  }
  if (entityType === "perencanaan") {
    const row = await db.prepare("SELECT created_by FROM audit_pkpt WHERE id = ?").bind(entityId).first<{ created_by: string }>();
    return row?.created_by ?? null;
  }
  if (entityType === "penugasan") {
    const row = await db.prepare("SELECT created_by FROM audit_assignments WHERE id = ?").bind(entityId).first<{ created_by: string }>();
    return row?.created_by ?? null;
  }
  return null;
}

async function nextPendingSignature(
  db: D1Database,
  entityType: string,
  entityId: string,
  documentVersion: number
): Promise<{ id: string; sign_order: number; signer_user_id: string | null; signer_role: string } | null> {
  return db.prepare(
    `SELECT id, sign_order, signer_user_id, signer_role FROM document_signatures
     WHERE entity_type = ? AND entity_id = ? AND document_version = ? AND status = 'pending'
     ORDER BY sign_order ASC, created_at ASC LIMIT 1`
  ).bind(entityType, entityId, documentVersion).first();
}

/** Beri tahu penandatangan berikutnya (urutan otomatis mengarah ke tujuannya). */
async function notifySignatureTurn(
  db: D1Database,
  entityType: string,
  entityId: string,
  documentVersion: number
): Promise<void> {
  // Semua signer pada slot aktif (sign_order terkecil) diberi tahu, bukan hanya satu.
  const active = await db.prepare(
    `SELECT id, signer_user_id, signer_role FROM document_signatures
     WHERE entity_type = ? AND entity_id = ? AND document_version = ? AND status = 'pending'
       AND sign_order = (SELECT MIN(sign_order) FROM document_signatures
         WHERE entity_type = ? AND entity_id = ? AND document_version = ? AND status = 'pending')
     ORDER BY created_at ASC`
  ).bind(entityType, entityId, documentVersion, entityType, entityId, documentVersion)
    .all<{ id: string; signer_user_id: string | null; signer_role: string }>();
  const label = SIGNATURE_ENTITY_LABELS[entityType as keyof typeof SIGNATURE_ENTITY_LABELS] || entityType;
  const link = await signatureLink(db, entityType, entityId);
  const notified = new Set<string>();
  for (const row of active.results ?? []) {
    if (!row.signer_user_id || notified.has(row.signer_user_id)) continue;
    notified.add(row.signer_user_id);
    await createNotification(db, {
      userId: row.signer_user_id,
      type: "SIGNATURE_REQUEST",
      title: "Menunggu TTD Anda",
      message: `${label} · ${row.signer_role} (versi ${documentVersion}). Buka notifikasi untuk menandatangani.`,
      link,
      signatureId: row.id,
    });
  }
}

/** Kabari pembuat entitas saat TTD selesai/ditolak. */
async function notifySignatureProgress(
  db: D1Database,
  opts: { entityType: string; entityId: string; actorId: string; actorName: string; rejected: boolean }
): Promise<void> {
  const creatorId = await entityCreatorId(db, opts.entityType, opts.entityId);
  if (!creatorId || creatorId === opts.actorId) return;
  const label = SIGNATURE_ENTITY_LABELS[opts.entityType as keyof typeof SIGNATURE_ENTITY_LABELS] || opts.entityType;
  await createNotification(db, {
    userId: creatorId,
    type: opts.rejected ? "SIGNATURE_REJECTED" : "SIGNATURE_SIGNED",
    title: opts.rejected ? "TTD ditolak" : "TTD masuk",
    message: `${opts.actorName} ${opts.rejected ? "menolak" : "menandatangani"} ${label}.`,
    link: await signatureLink(db, opts.entityType, opts.entityId),
  });
}


function effectiveSlot(row: { entity_type: string; slot?: string | null; sign_order?: number | null; signer_role?: string | null }): string {
  return isSignatureSlot(row.slot)
    ? row.slot
    : slotForOrder(row.entity_type, row.sign_order ?? 1, row.signer_role ?? undefined);
}

/** Semua baris slot sebelumnya (peringkat lebih kecil) wajib signed penuh. */
async function slotTurnError(
  db: D1Database,
  row: { entity_type: string; entity_id: string; document_version: number; slot?: string | null; sign_order?: number | null; signer_role?: string | null }
): Promise<string | null> {
  const currentRank = slotRank(row.entity_type, effectiveSlot(row));
  if (currentRank <= 1) return null;
  const rows = await db.prepare(
    "SELECT slot, sign_order, signer_role, status FROM document_signatures WHERE entity_type = ? AND entity_id = ? AND document_version = ?"
  ).bind(row.entity_type, row.entity_id, row.document_version).all<any>();
  for (const prev of rows.results ?? []) {
    const prevRank = slotRank(row.entity_type, effectiveSlot(prev));
    if (prevRank < currentRank && prev.status !== "signed") {
      return "Slot tanda tangan sebelumnya belum selesai (menunggu semua signer slot sebelumnya)";
    }
  }
  return null;
}

/** Maker ≠ Checker ≠ Approver untuk slot approved. */
async function selfApprovalError(
  db: D1Database,
  userId: string,
  row: { entity_type: string; entity_id: string; document_version: number; slot?: string | null; sign_order?: number | null; signer_role?: string | null }
): Promise<string | null> {
  if (effectiveSlot(row) !== "approved") return null;
  const creatorId = await entityCreatorId(db, row.entity_type, row.entity_id);
  if (creatorId && creatorId === userId) return "Self-approval ditolak: Anda adalah pembuat entitas ini";
  const prepared = await db.prepare(
    "SELECT signer_user_id, slot, sign_order, signer_role FROM document_signatures WHERE entity_type = ? AND entity_id = ? AND document_version = ? AND signer_user_id = ?"
  ).bind(row.entity_type, row.entity_id, row.document_version, userId).all<any>();
  if ((prepared.results ?? []).some((r) => effectiveSlot(r) === "prepared")) {
    return "Self-approval ditolak: penyusun (slot prepared) tidak dapat menyetujui dokumen yang sama";
  }
  return null;
}

app.get("/inbox", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT ds.*, u.nama AS signer_nama_akun
     FROM document_signatures ds LEFT JOIN users u ON u.id = ds.signer_user_id
     WHERE ds.signer_user_id = ? AND ds.status = 'pending'
       AND ds.sign_order = (SELECT MIN(s2.sign_order) FROM document_signatures s2
         WHERE s2.entity_type = ds.entity_type AND s2.entity_id = ds.entity_id
           AND s2.document_version = ds.document_version AND s2.status = 'pending')
     ORDER BY ds.created_at DESC LIMIT 100`
  ).bind(user.id).all();
  const data = await Promise.all((rows.results ?? []).map(async (row: any) => ({
    ...row,
    slot: effectiveSlot(row),
    link: await signatureLink(c.env.DB, row.entity_type, row.entity_id),
  })));
  return c.json({ data });
});

// Riwayat TTD satu entitas (dipakai blok TTD kontekstual di halaman detail).
app.get("/entity/:entityType/:entityId", async (c) => {
  const user = c.get("user");
  const entityType = c.req.param("entityType");
  const entityId = c.req.param("entityId");
  if (!isSignatureEntityType(entityType)) return c.json({ message: "Jenis entitas TTD tidak valid" }, 400);
  if (!(await canReadEntitySignatures(c.env.DB, user, entityType, entityId))) {
    return c.json({ message: "Akses ditolak" }, 403);
  }
  const rows = await c.env.DB.prepare(
    `SELECT ds.*, u.nama AS signer_nama_akun
     FROM document_signatures ds LEFT JOIN users u ON u.id = ds.signer_user_id
     WHERE ds.entity_type = ? AND ds.entity_id = ?
     ORDER BY ds.document_version DESC, ds.sign_order ASC, ds.created_at ASC LIMIT 200`
  ).bind(entityType, entityId).all();
  return c.json({ data: rows.results ?? [], label: SIGNATURE_ENTITY_LABELS[entityType] });
});

// Ajukan permintaan TTD (internal dan/atau eksternal).
async function handleSignatureRequest(c: Context<Env>) {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const paramType = c.req.param("entityType");
  const paramId = c.req.param("entityId");
  const entityType = isSignatureEntityType(paramType) ? paramType : String(body.entity_type || "");
  const entityId = String(paramId || body.entity_id || "").trim().slice(0, 100);
  const versionRaw = Number(body.document_version ?? 1);
  const documentVersion = Number.isInteger(versionRaw) && versionRaw >= 1 ? versionRaw : 1;
  if (!isSignatureEntityType(entityType)) return c.json({ message: "Jenis entitas TTD tidak valid" }, 400);
  if (!entityId) return c.json({ message: "ID entitas wajib diisi" }, 400);
  const rawSigners = Array.isArray(body.signers) ? body.signers : [];
  if (!rawSigners.length || rawSigners.length > 10) {
    return c.json({ message: "Isi 1–10 penandatangan" }, 400);
  }

  const statements: D1PreparedStatement[] = [];
  const seen = new Set<string>();
  const existingKeys = new Set<string>();
  const existingRows = await c.env.DB.prepare(
    "SELECT slot, sign_order, signer_role, signer_key FROM document_signatures WHERE entity_type = ? AND entity_id = ? AND document_version = ?"
  ).bind(entityType, entityId, documentVersion).all<any>();
  for (const existing of existingRows.results ?? []) {
    if (existing.signer_key) existingKeys.add(`${effectiveSlot(existing)}|${existing.signer_key}`);
  }
  for (const [index, raw] of rawSigners.entries()) {
    const slotRaw = raw?.slot !== undefined ? String(raw.slot) : "";
    if (slotRaw && !isSignatureSlot(slotRaw)) return c.json({ message: `Slot TTD tidak valid: ${slotRaw}` }, 400);
    const signOrder = slotRaw ? slotRank(entityType, slotRaw) : index + 1;
    const userId = raw?.user_id ? String(raw.user_id) : "";
    const method = String(raw?.signature_method || "digital");
    if (!isSignatureMethod(method)) return c.json({ message: "Metode TTD tidak valid" }, 400);
    if (userId) {
      if (seen.has(`u:${userId}`)) return c.json({ message: "Penandatangan duplikat" }, 400);
      seen.add(`u:${userId}`);
      const signer = await c.env.DB.prepare(
        "SELECT id, nama, role FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?"
      ).bind(userId, demoFlag(user)).first<{ id: string; nama: string; role: string }>();
      if (!signer) return c.json({ message: "Salah satu penandatangan tidak ditemukan atau tidak aktif" }, 400);
      const slotValue = isSignatureSlot(slotRaw) ? slotRaw : undefined;
      const proposedKey = `${slotValue ?? slotForOrder(entityType, signOrder, String(raw?.signer_role || signer.role))}|${signerKeyFor(signer.nama, signer.id, method)}`;
      if (existingKeys.has(proposedKey)) return c.json({ message: `Penandatangan ${signer.nama} sudah ada pada slot tersebut` }, 400);
      existingKeys.add(proposedKey);
      statements.push(signatureStatement(c.env.DB, {
        entityType, entityId, documentVersion, signOrder, slot: slotValue,
        signerUserId: signer.id, signerName: signer.nama,
        signerRole: String(raw?.signer_role || signer.role).slice(0, 60),
        signerType: "internal", signatureMethod: method,
      }));
    } else {
      const name = String(raw?.signer_name || "").trim().slice(0, 200);
      if (!name) return c.json({ message: "Nama penandatangan eksternal wajib diisi" }, 400);
      if (method === "digital") return c.json({ message: "TTD eksternal memakai metode upload_basah atau otp_email" }, 400);
      const key = `e:${name.toLowerCase()}`;
      if (seen.has(key)) return c.json({ message: "Penandatangan duplikat" }, 400);
      seen.add(key);
      const slotValue = isSignatureSlot(slotRaw) ? slotRaw : undefined;
      const proposedKeyExt = `${slotValue ?? slotForOrder(entityType, signOrder, String(raw?.signer_role || ""))}|${signerKeyFor(name, null, method)}`;
      if (existingKeys.has(proposedKeyExt)) return c.json({ message: `Penandatangan eksternal ${name} sudah ada pada slot tersebut` }, 400);
      existingKeys.add(proposedKeyExt);
      statements.push(signatureStatement(c.env.DB, {
        entityType, entityId, documentVersion, signOrder, slot: slotValue,
        signerUserId: null, signerName: name,
        signerRole: String(raw?.signer_role || "Eksternal").slice(0, 60),
        signerType: "external", signatureMethod: method,
      }));
    }
  }
  await c.env.DB.batch(statements);
  // Urutan otomatis: hanya penandatangan pertama yang langsung diberi tahu.
  await notifySignatureTurn(c.env.DB, entityType, entityId, documentVersion);
  await writeLog(c.env.DB, user, "SIGNATURE_REQUESTED",
    `Mengajukan ${statements.length} TTD untuk ${SIGNATURE_ENTITY_LABELS[entityType]} ${entityId} (versi ${documentVersion})`);
  return c.json({ message: `${statements.length} permintaan TTD dibuat`, requested: statements.length }, 201);
}

app.post("/request", writeRoles, handleSignatureRequest);
// Alias kanonis master-rilis (path aman dari konflik /:id/sign):
// POST /api/signatures/entity/:entity_type/:entity_id
app.post("/entity/:entityType/:entityId", writeRoles, handleSignatureRequest);

// Tanda tangani giliran saya (internal, digital).
app.post("/:id/sign", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const row = await c.env.DB.prepare("SELECT * FROM document_signatures WHERE id = ?").bind(id).first<any>();
  if (!row) return c.json({ message: "Permintaan TTD tidak ditemukan" }, 404);
  if (row.status !== "pending") return c.json({ message: "TTD ini sudah diproses" }, 409);
  if (row.entity_type === "laporan") {
    const report = await c.env.DB.prepare("SELECT status FROM audit_reports WHERE id = ? AND deleted_at IS NULL")
      .bind(row.entity_id).first<{ status: string }>();
    if (!report || report.status !== "approved") {
      return c.json({ message: "Tanda tangan baru dapat dilakukan setelah laporan disetujui Manager" }, 409);
    }
  }
  if (!row.signer_user_id || row.signer_user_id !== user.id) {
    return c.json({ message: "Bukan giliran TTD Anda" }, 403);
  }
  const next = await nextPendingSignature(c.env.DB, row.entity_type, row.entity_id, row.document_version);
  if (!next || next.sign_order !== row.sign_order) {
    return c.json({ message: "Menunggu penandatangan sebelumnya" }, 409);
  }
  const acting = await resolveActing(c.env.DB, user, body.acting_as, body.delegation_id);
  if (!acting.ok) return c.json({ message: acting.message }, 400);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const slotError = await slotTurnError(c.env.DB, row);
  if (slotError) return c.json({ message: slotError }, 409);
  const selfError = await selfApprovalError(c.env.DB, user.id, row);
  if (selfError) return c.json({ message: selfError }, 403);

  // Approve final LHA/penutupan/executive/format: hanya Manager, atau
  // Supervisor acting sebagai Manager dengan delegasi aktif (atau flag
  // allow_supervisor_acting_final_approval + catatan wajib).
  let finalActingAs: string | null = acting.actingAs;
  let finalDelegationId: string | null = acting.delegation?.id ?? null;
  const effectiveRowSlot = effectiveSlot(row);
  const isFinalApprovalEntity = ["laporan", "penutupan", "executive_summary", "format_laporan"].includes(row.entity_type);
  if (effectiveRowSlot === "approved" && isFinalApprovalEntity && canonicalRole(user) !== "manager") {
    const rules = await getWorkflowRules(c.env.DB);
    if (acting.actingAs !== "manager") {
      if (rules.allow_supervisor_acting_final_approval && canonicalRole(user) === "supervisor" && note) {
        finalActingAs = "manager";
        finalDelegationId = null;
      } else {
        return c.json({
          message: rules.allow_supervisor_acting_final_approval
            ? "Approve final oleh Supervisor wajib catatan acting Manager"
            : "Approve final hanya untuk Manager atau Supervisor dengan delegasi aktif sebagai Manager",
        }, 403);
      }
    }
  }
  const now = new Date().toISOString();
  // Snapshot gambar tanda tangan pribadi ke R2 agar dokumen lama tidak berubah
  // bila pengguna mengganti tanda tangannya kemudian.
  let signatureKey: string | null = null;
  let signatureContentType: string | null = null;
  const personal = await c.env.DB.prepare(
    "SELECT r2_key, content_type, pin_hash, pin_failed, pin_locked_until FROM user_signatures WHERE user_id = ?"
  ).bind(user.id).first<{ r2_key: string; content_type: string; pin_hash: string | null; pin_failed: number; pin_locked_until: string | null }>();

  // Wajib sudah membuat TTD digital + PIN sendiri sebelum menandatangani.
  if (!personal || !personal.pin_hash) {
    return c.json({ message: "Buat tanda tangan digital dan PIN terlebih dahulu di profil sebelum menandatangani." }, 409);
  }
  const pin = typeof body.pin === "string" ? body.pin : "";
  const pinError = validatePin(pin);
  if (pinError) return c.json({ message: pinError }, 400);
  const nowPin = new Date();
  if (personal.pin_locked_until && personal.pin_locked_until > nowPin.toISOString()) {
    const minutes = Math.ceil((new Date(personal.pin_locked_until).getTime() - nowPin.getTime()) / 60000);
    return c.json({ message: `PIN terkunci sementara. Coba lagi dalam ${minutes} menit.` }, 429);
  }
  if (!(await verifyPassword(pin, personal.pin_hash))) {
    const failed = (personal.pin_locked_until && personal.pin_locked_until <= nowPin.toISOString() ? 0 : personal.pin_failed) + 1;
    const lockedUntil = failed >= PIN_MAX_FAILED ? new Date(nowPin.getTime() + PIN_LOCK_MINUTES * 60000).toISOString() : null;
    await c.env.DB.prepare("UPDATE user_signatures SET pin_failed = ?, pin_locked_until = ? WHERE user_id = ?")
      .bind(failed, lockedUntil, user.id).run();
    return c.json({ message: lockedUntil ? `PIN salah ${failed}x. PIN terkunci ${PIN_LOCK_MINUTES} menit.` : "PIN tanda tangan salah" }, 401);
  }
  await c.env.DB.prepare("UPDATE user_signatures SET pin_failed = 0, pin_locked_until = NULL WHERE user_id = ?")
    .bind(user.id).run();
  if (personal) {
    try {
      const source = await c.env.EVIDENCE_BUCKET.get(personal.r2_key);
      if (source) {
        const ext = personal.content_type === "image/webp" ? "webp" : "png";
        signatureKey = `signed-signatures/central/${id}.${ext}`;
        signatureContentType = personal.content_type;
        await c.env.EVIDENCE_BUCKET.put(signatureKey, source.body, {
          httpMetadata: { contentType: personal.content_type },
        });
      }
    } catch (error) {
      // TTD tetap sah sebagai catatan digital walau snapshot gambar gagal.
      console.error("Signature image snapshot failed:", error);
      signatureKey = null;
      signatureContentType = null;
    }
  }
  const updated = await c.env.DB.prepare(
    `UPDATE document_signatures
     SET status = 'signed', signature_method = 'digital', signed_at = ?, note = ?,
         acting_as = ?, delegation_id = ?, signature_key = ?, signature_content_type = ?
     WHERE id = ? AND status = 'pending'`
  ).bind(now, note || null, finalActingAs, finalDelegationId, signatureKey, signatureContentType, id).run();
  if ((updated.meta?.changes ?? 0) < 1) return c.json({ message: "TTD berubah oleh pengguna lain. Muat ulang." }, 409);
  await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE signature_id = ? AND user_id = ?")
    .bind(id, user.id).run().catch(() => undefined);
  await writeLog(c.env.DB, user, "SIGNATURE_SIGNED",
    `Menandatangani ${SIGNATURE_ENTITY_LABELS[row.entity_type as keyof typeof SIGNATURE_ENTITY_LABELS] || row.entity_type} ${row.entity_id}` +
    `${finalActingAs ? ` sebagai ${finalActingAs} (delegasi ${finalDelegationId})` : ""}${note ? ` — catatan: ${note}` : ""}`);
  // Arahkan otomatis ke penandatangan berikutnya + kabari pembuat entitas.
  await notifySignatureTurn(c.env.DB, row.entity_type, row.entity_id, row.document_version);
  await notifySignatureProgress(c.env.DB, {
    entityType: row.entity_type, entityId: row.entity_id,
    actorId: user.id, actorName: user.nama || user.id, rejected: false,
  });
  return c.json({
    message: signatureKey
      ? "TTD tercatat"
      : "TTD tercatat, tetapi gambar tanda tangan belum diatur di profil (menu profil → tanda tangan)",
    status: "signed",
    has_signature_image: Boolean(signatureKey),
  });
});

// Tolak TTD (wajib alasan).
app.post("/:id/reject", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  if (!note) return c.json({ message: "Alasan penolakan wajib diisi" }, 400);
  const row = await c.env.DB.prepare("SELECT * FROM document_signatures WHERE id = ?").bind(id).first<any>();
  if (!row) return c.json({ message: "Permintaan TTD tidak ditemukan" }, 404);
  if (row.status !== "pending") return c.json({ message: "TTD ini sudah diproses" }, 409);
  if (!row.signer_user_id || row.signer_user_id !== user.id) return c.json({ message: "Bukan giliran TTD Anda" }, 403);
  const next = await nextPendingSignature(c.env.DB, row.entity_type, row.entity_id, row.document_version);
  if (!next || next.sign_order !== row.sign_order) return c.json({ message: "Menunggu penandatangan sebelumnya" }, 409);
  const slotError = await slotTurnError(c.env.DB, row);
  if (slotError) return c.json({ message: slotError }, 409);
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    "UPDATE document_signatures SET status = 'rejected', signed_at = ?, note = ? WHERE id = ? AND status = 'pending'"
  ).bind(now, note, id).run();
  await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE signature_id = ? AND user_id = ?")
    .bind(id, user.id).run().catch(() => undefined);
  await writeLog(c.env.DB, user, "SIGNATURE_REJECTED",
    `Menolak TTD ${row.entity_type} ${row.entity_id}: ${note}`);
  await notifySignatureProgress(c.env.DB, {
    entityType: row.entity_type, entityId: row.entity_id,
    actorId: user.id, actorName: user.nama || user.id, rejected: true,
  });
  return c.json({ message: "Penolakan TTD tercatat", status: "rejected" });
});

// Catat hasil TTD eksternal (scan basah / OTP email) oleh staf yang mengelola dokumen.
app.post("/:id/external", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const method = String(body.signature_method || "");
  const signatureRef = String(body.signature_ref || "").trim().slice(0, 500);
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  if (!["upload_basah", "otp_email"].includes(method)) {
    return c.json({ message: "Metode TTD eksternal harus upload_basah atau otp_email" }, 400);
  }
  if (!signatureRef) return c.json({ message: "Referensi bukti TTD (file/OTP) wajib diisi" }, 400);
  const row = await c.env.DB.prepare("SELECT * FROM document_signatures WHERE id = ?").bind(id).first<any>();
  if (!row) return c.json({ message: "Permintaan TTD tidak ditemukan" }, 404);
  if (row.status !== "pending") return c.json({ message: "TTD ini sudah diproses" }, 409);
  if (row.signer_user_id) return c.json({ message: "TTD ini milik pengguna internal, bukan eksternal" }, 400);
  if (row.entity_type === "laporan") {
    const report = await c.env.DB.prepare("SELECT status FROM audit_reports WHERE id = ? AND deleted_at IS NULL")
      .bind(row.entity_id).first<{ status: string }>();
    if (!report || report.status !== "approved") {
      return c.json({ message: "Tanda tangan baru dapat dilakukan setelah laporan disetujui Manager" }, 409);
    }
  }

  const next = await nextPendingSignature(c.env.DB, row.entity_type, row.entity_id, row.document_version);
  if (!next || next.sign_order !== row.sign_order) return c.json({ message: "Menunggu penandatangan sebelumnya" }, 409);
  const slotError = await slotTurnError(c.env.DB, row);
  if (slotError) return c.json({ message: slotError }, 409);
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `UPDATE document_signatures
     SET status = 'signed', signature_method = ?, signature_ref = ?, signed_at = ?, note = ?
     WHERE id = ? AND status = 'pending'`
  ).bind(method, signatureRef, now, note || null, id).run();
  await c.env.DB.prepare("UPDATE notifications SET is_read = 1 WHERE signature_id = ?").bind(id).run().catch(() => undefined);
  await writeLog(c.env.DB, user, "SIGNATURE_EXTERNAL_RECORDED",
    `Mencatat TTD eksternal (${method}) untuk ${row.entity_type} ${row.entity_id} oleh ${row.signer_name} — ref ${signatureRef.slice(0, 120)}`);
  await notifySignatureTurn(c.env.DB, row.entity_type, row.entity_id, row.document_version);
  await notifySignatureProgress(c.env.DB, {
    entityType: row.entity_type, entityId: row.entity_id,
    actorId: user.id, actorName: user.nama || user.id, rejected: false,
  });
  return c.json({ message: "TTD eksternal tercatat", status: "signed" });
});

// Gambar tanda tangan TTD terpusat (akses mengikuti entitasnya).
app.get("/:id/image", async (c) => {
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT * FROM document_signatures WHERE id = ?").bind(c.req.param("id"))
    .first<any>();
  if (!row?.signature_key) return c.json({ message: "Gambar tanda tangan tidak tersedia" }, 404);
  if (!(await canReadEntitySignatures(c.env.DB, user, row.entity_type, row.entity_id))) {
    return c.json({ message: "Akses ditolak" }, 403);
  }
  const object = await c.env.EVIDENCE_BUCKET.get(row.signature_key);
  if (!object) return c.json({ message: "Berkas tanda tangan tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": row.signature_content_type || object.httpMetadata?.contentType || "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export default app;
