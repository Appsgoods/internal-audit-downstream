import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { validateUpload } from "../lib/validation";

const app = new Hono<Env>();

app.post("/upload", async (c) => {
  const user = c.get("user");
  const formData = await c.req.parseBody();
  const file = formData["file"];
  const findingId = typeof formData["finding_id"] === "string" ? formData["finding_id"] : "";
  const actionPlanId = typeof formData["action_plan_id"] === "string" ? formData["action_plan_id"] : "";

  if (!(file instanceof File) || !findingId || !actionPlanId) {
    return c.json({ message: "File, ID Temuan, dan ID Action Plan wajib diisi" }, 400);
  }

  const err = validateUpload(file.type, file.size);
  if (err) return c.json({ message: err }, 400);

  // Pastikan action plan benar-benar milik temuan yang dikirim dan belum diarsipkan.
  const plan = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.pic_id
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id = ? AND ap.finding_id = ?
       AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(actionPlanId, findingId).first<{ id: string; finding_id: string; pic_id: string }>();

  if (!plan) return c.json({ message: "Action plan tidak ditemukan atau tidak sesuai dengan temuan" }, 404);
  if (user.role === "PIC" && plan.pic_id !== user.id) {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const safeExtension = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) || "bin";
  const r2Key = `evidence/${findingId}/${actionPlanId}/${crypto.randomUUID()}.${safeExtension}`;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  // Simpan metadata terlebih dahulu; jika R2 gagal, tidak ada metadata yatim.
  await c.env.EVIDENCE_BUCKET.put(r2Key, file.stream(), {
    httpMetadata: { contentType: file.type },
  });

  try {
    await c.env.DB.prepare(
      `INSERT INTO evidence_files (id, action_plan_id, finding_id, uploaded_by, r2_key, file_name, content_type, size_bytes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, actionPlanId, findingId, user.id, r2Key, file.name.slice(0, 255), file.type, file.size, now).run();
  } catch (error) {
    await c.env.EVIDENCE_BUCKET.delete(r2Key);
    throw error;
  }

  return c.json({ id, file_name: file.name }, 201);
});

app.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");

  const ev = await c.env.DB.prepare(
    `SELECT ef.*, ap.pic_id
     FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     JOIN findings f ON f.id = ef.finding_id
     WHERE ef.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(id).first<any>();
  if (!ev) return c.json({ message: "File tidak ditemukan" }, 404);
  if (user.role === "PIC" && ev.pic_id !== user.id) {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const object = await c.env.EVIDENCE_BUCKET.get(ev.r2_key);
  if (!object) return c.json({ message: "File fisik tidak ditemukan" }, 404);

  const safeName = String(ev.file_name || "evidence").replace(/[\r\n"\\]/g, "_");
  return new Response(object.body, {
    headers: {
      "Content-Type": ev.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(ev.file_name || "evidence")}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
});

export default app;
