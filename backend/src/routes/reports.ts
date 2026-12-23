import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { canAccessCreatorWorld, demoCreatorCondition, isDemoActor } from "../lib/demo-scope";
import { canonicalRole } from "../lib/access-control";

const app = new Hono<Env>();

// --- Arsip dokumen (Berita Acara & LHA tersimpan) ---
const DOC_TYPES = ["berita_acara", "lha"];

// Arsip dokumen bersifat global; akun demo hanya membaca dunianya dan tidak
// boleh menulis ke arsip bersama.
app.use("*", async (c, next) => {
  const user = c.get("user");
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && isDemoActor(user)) {
    return c.json({ message: "Akun demo tidak dapat mengubah arsip dokumen" }, 403);
  }
  if (mutating && canonicalRole(user) === "admin") {
    return c.json({ message: "Admin Sistem tidak dapat mengubah arsip dokumen audit" }, 403);
  }
  await next();
});

app.get("/documents", async (c) => {
  const user = c.get("user");
  const assignmentId = c.req.query("assignment_id") || "";
  const docType = c.req.query("doc_type") || "";
  const where: string[] = [demoCreatorCondition("d.created_by", user), "d.deleted_at IS NULL"];
  const binds: unknown[] = [];
  if (assignmentId) { where.push("d.assignment_id = ?"); binds.push(assignmentId); }
  if (docType) {
    if (!DOC_TYPES.includes(docType)) return c.json({ message: "Jenis dokumen tidak valid" }, 400);
    where.push("d.doc_type = ?"); binds.push(docType);
  }
  const rows = await c.env.DB.prepare(
    `SELECT d.id, d.doc_type, d.title, d.assignment_id, d.created_at, u.nama AS created_by_nama,
            a.nomor_surat AS assignment_nomor
     FROM audit_documents d
     LEFT JOIN users u ON u.id = d.created_by
     LEFT JOIN audit_assignments a ON a.id = d.assignment_id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY d.created_at DESC LIMIT 200`
  ).bind(...binds).all();
  return c.json({ data: rows.results });
});

app.get("/documents/:id", async (c) => {
  const row = await c.env.DB.prepare(
    `SELECT d.*, u.is_demo AS creator_is_demo FROM audit_documents d
     LEFT JOIN users u ON u.id = d.created_by WHERE d.id = ? AND d.deleted_at IS NULL`
  ).bind(c.req.param("id")).first<any>();
  if (!row) return c.json({ message: "Dokumen tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(c.get("user"), row.creator_is_demo)) return c.json({ message: "Dokumen tidak ditemukan" }, 404);
  return c.json({ data: row });
});

app.post("/documents", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const docType = String(body.doc_type || "");
  if (!DOC_TYPES.includes(docType)) return c.json({ message: "Jenis dokumen tidak valid" }, 400);
  const title = String(body.title || "").trim().slice(0, 200);
  if (!title) return c.json({ message: "Judul dokumen wajib diisi" }, 400);
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) return c.json({ message: "Isi dokumen wajib diisi" }, 400);
  if (content.length > 200000) return c.json({ message: "Isi dokumen terlalu panjang" }, 400);
  const assignmentId = body.assignment_id ? String(body.assignment_id) : null;
  if (assignmentId) {
    const exists = await c.env.DB.prepare("SELECT id FROM audit_assignments WHERE id = ? AND deleted_at IS NULL").bind(assignmentId).first();
    if (!exists) return c.json({ message: "Penugasan audit tidak ditemukan" }, 400);
  }
  const meta = body.meta && typeof body.meta === "object" ? JSON.stringify(body.meta).slice(0, 20000) : null;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO audit_documents (id, doc_type, title, assignment_id, content, meta_json, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, docType, title, assignmentId, content, meta, user.id, now).run();
  await writeLog(c.env.DB, user, "DOCUMENT_SAVED", `Menyimpan dokumen ${docType === "lha" ? "Laporan Hasil Audit" : "Berita Acara"}: ${title}`);
  return c.json({ id, message: "Dokumen berhasil diarsipkan" }, 201);
});

app.delete("/documents/:id", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const role = canonicalRole(user);
  if (role !== "manager" && role !== "supervisor") {
    return c.json({ message: "Hanya Manager atau Supervisor yang dapat mengarsipkan dokumen" }, 403);
  }
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare(
    `SELECT d.title, u.is_demo AS creator_is_demo FROM audit_documents d
     LEFT JOIN users u ON u.id = d.created_by WHERE d.id = ? AND d.deleted_at IS NULL`
  ).bind(id).first<{ title: string; creator_is_demo: number | null }>();
  if (!existing) return c.json({ message: "Dokumen tidak ditemukan" }, 404);
  if (!canAccessCreatorWorld(user, existing.creator_is_demo)) return c.json({ message: "Dokumen tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  await c.env.DB.prepare("UPDATE audit_documents SET deleted_at = ?, deleted_by = ?, deleted_reason = ? WHERE id = ?")
    .bind(new Date().toISOString(), user.id, reason || null, id).run();
  await writeLog(c.env.DB, user, "DOCUMENT_ARCHIVED", `Mengarsipkan dokumen tersimpan: ${existing.title}${reason ? ` — alasan: ${reason}` : ""}`);
  return c.json({ message: "Dokumen diarsipkan" });
});

export default app;
