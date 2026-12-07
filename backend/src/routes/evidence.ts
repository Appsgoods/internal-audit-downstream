import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auditLogStatement } from "../lib/audit";
import { hasValidUploadSignature, MAX_UPLOAD_BYTES, validateUpload } from "../lib/validation";

const app = new Hono<Env>();

app.post("/upload", async (c) => {
  const user = c.get("user");
  const contentLength = Number(c.req.header("Content-Length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return c.json({ message: "Ukuran file maksimal 10MB" }, 413);
  }

  const formData = await c.req.parseBody();
  const file = formData["file"];
  const findingId = formData["finding_id"] as string;
  const actionPlanId = formData["action_plan_id"] as string;

  if (!(file instanceof File) || !findingId || !actionPlanId) {
    return c.json({ message: "File, ID Temuan, dan ID Action Plan wajib diisi" }, 400);
  }

  const err = validateUpload(file.type, file.size);
  if (err) return c.json({ message: err }, 400);

  const plan = await c.env.DB.prepare(
    `SELECT ap.id, ap.pic_id, f.judul FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id = ? AND ap.finding_id = ?
       AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(actionPlanId, findingId).first<{ id: string; pic_id: string; judul: string }>();
  if (!plan) return c.json({ message: "Action Plan tidak ditemukan" }, 404);

  if (user.role === "PIC") {
    if (plan.pic_id !== user.id) return c.json({ message: "Akses ditolak" }, 403);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!hasValidUploadSignature(file.type, bytes)) {
    return c.json({ message: "Isi file tidak sesuai dengan format yang dipilih" }, 400);
  }

  const safeName = file.name
    .replace(/[\\/]/g, "_")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 200) || "evidence";
  const extension = file.type === "application/pdf" ? "pdf" : file.type === "image/jpeg" ? "jpg" : "png";
  const r2Key = `evidence/${findingId}/${actionPlanId}/${crypto.randomUUID()}.${extension}`;

  await c.env.EVIDENCE_BUCKET.put(r2Key, bytes, {
    httpMetadata: { contentType: file.type },
  });

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [
    c.env.DB.prepare(
      `INSERT INTO evidence_files (id, action_plan_id, finding_id, uploaded_by, r2_key, file_name, content_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, actionPlanId, findingId, user.id, r2Key, safeName, file.type, file.size, now),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, created_at)
       VALUES (?, ?, ?, ?, 'EVIDENCE_UPLOAD', ?)`
    ).bind(crypto.randomUUID(), actionPlanId, user.id, user.role, now),
    auditLogStatement(c.env.DB, user, "UPLOAD_EVIDENCE", `Mengunggah bukti untuk temuan "${plan.judul}"`),
  ];

  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    try {
      await c.env.EVIDENCE_BUCKET.delete(r2Key);
    } catch (cleanupError) {
      console.error("Failed to remove orphaned evidence object:", cleanupError);
    }
    throw error;
  }

  return c.json({ id, file_name: safeName }, 201);
});

app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang dapat menghapus evidence" }, 403);

  const body = await c.req.json<{ reason?: unknown }>().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 10 || reason.length > 1000) {
    return c.json({ message: "Alasan penghapusan wajib diisi (10–1.000 karakter)" }, 400);
  }

  const evidence = await c.env.DB.prepare(
    `SELECT ef.id, ef.action_plan_id, ef.finding_id, ef.r2_key, ef.file_name,
            ef.content_type, ef.size_bytes, ef.uploaded_by, ef.created_at,
            ap.status, ap.updated_at, f.judul
     FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     JOIN findings f ON f.id = ef.finding_id
     WHERE ef.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(c.req.param("id")).first<{
    id: string;
    action_plan_id: string;
    finding_id: string;
    r2_key: string;
    file_name: string;
    content_type: string;
    size_bytes: number;
    uploaded_by: string;
    created_at: string;
    status: string;
    updated_at: string | null;
    judul: string;
  }>();
  if (!evidence) return c.json({ message: "Evidence tidak ditemukan" }, 404);
  if (!["Belum Jalan", "Jalan", "Perlu Perbaikan"].includes(evidence.status)) {
    return c.json({
      message: "Evidence tidak dapat dihapus setelah tindak lanjut dikirim untuk verifikasi atau sudah diverifikasi.",
    }, 409);
  }

  const existingObject = await c.env.EVIDENCE_BUCKET.get(evidence.r2_key);
  const backupBytes = existingObject ? new Uint8Array(await existingObject.arrayBuffer()) : null;
  try {
    await c.env.EVIDENCE_BUCKET.delete(evidence.r2_key);
  } catch (error) {
    console.error("Failed to delete evidence object from R2:", error);
    return c.json({ message: "File evidence gagal dihapus dari penyimpanan. Metadata tetap dipertahankan." }, 502);
  }

  const now = new Date().toISOString();
  let results: D1Result[];
  try {
    results = await c.env.DB.batch([
      c.env.DB.prepare(
        `DELETE FROM evidence_files
         WHERE id = ? AND action_plan_id = ? AND finding_id = ?
           AND EXISTS (
             SELECT 1 FROM action_plans ap
             JOIN findings f ON f.id = ap.finding_id
             WHERE ap.id = evidence_files.action_plan_id
               AND f.id = evidence_files.finding_id
               AND ap.archived_at IS NULL AND f.archived_at IS NULL
               AND ap.status IN ('Belum Jalan', 'Jalan', 'Perlu Perbaikan')
           )`
      ).bind(evidence.id, evidence.action_plan_id, evidence.finding_id),
      c.env.DB.prepare(
        `INSERT INTO action_plan_activities
         (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
         SELECT ?, ?, ?, ?, 'EVIDENCE_DELETE', ?, ? WHERE changes() = 1`
      ).bind(
        crypto.randomUUID(),
        evidence.action_plan_id,
        user.id,
        user.role,
        JSON.stringify({ file_name: evidence.file_name, reason }),
        now
      ),
      c.env.DB.prepare(
        `INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at)
         SELECT ?, ?, ?, ?, 'DELETE_EVIDENCE', ?, ? WHERE changes() = 1`
      ).bind(
        crypto.randomUUID(),
        user.id,
        user.nama,
        user.role,
        `Menghapus evidence "${evidence.file_name}" untuk temuan "${evidence.judul}". Alasan: ${reason}`,
        now
      ),
    ]);
  } catch (error) {
    if (backupBytes) {
      try {
        await c.env.EVIDENCE_BUCKET.put(evidence.r2_key, backupBytes, {
          httpMetadata: { contentType: evidence.content_type },
        });
      } catch (restoreError) {
        console.error("Failed to restore evidence object after D1 deletion failure:", restoreError);
        return c.json({ message: "Penghapusan gagal dan pemulihan file R2 juga gagal. Periksa laporan konsistensi evidence." }, 500);
      }
    }
    console.error("Failed to delete evidence metadata from D1:", error);
    return c.json({ message: "Metadata evidence gagal dihapus. File penyimpanan telah dipulihkan jika tersedia." }, 500);
  }

  if ((results[0]?.meta.changes ?? 0) === 0) {
    if (backupBytes) {
      try {
        await c.env.EVIDENCE_BUCKET.put(evidence.r2_key, backupBytes, {
          httpMetadata: { contentType: evidence.content_type },
        });
      } catch (restoreError) {
        console.error("Failed to restore evidence after concurrent state change:", restoreError);
        return c.json({ message: "Status tindak lanjut berubah dan file tidak dapat dipulihkan. Periksa laporan konsistensi evidence." }, 500);
      }
    }
    return c.json({ message: "Status tindak lanjut berubah; evidence dipertahankan. Muat ulang lalu coba lagi." }, 409);
  }

  return c.json({ message: `Evidence "${evidence.file_name}" berhasil dihapus.` });
});

app.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");

  const ev = await c.env.DB.prepare(
    `SELECT ef.* FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     JOIN findings f ON f.id = ef.finding_id
     WHERE ef.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(id).first<any>();
  if (!ev) return c.json({ message: "File tidak ditemukan" }, 404);

  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE id = ? AND pic_id = ? AND archived_at IS NULL"
    ).bind(ev.action_plan_id, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const object = await c.env.EVIDENCE_BUCKET.get(ev.r2_key);
  if (!object) return c.json({ message: "File fisik tidak ditemukan" }, 404);

  return new Response(object.body, {
    headers: {
      "Content-Type": ev.content_type || "application/octet-stream",
      "Content-Disposition": `inline; filename="evidence"; filename*=UTF-8''${encodeURIComponent(ev.file_name)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export default app;