import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";

const app = new Hono<Env>();

async function canAccessFinding(db: D1Database, findingId: string, user: {id:string;role:string}) {
  const finding = await db.prepare("SELECT id FROM findings WHERE id = ? AND archived_at IS NULL").bind(findingId).first();
  if (!finding) return { ok: false as const, status: 404 as const, message: "Temuan tidak ditemukan" };
  if (user.role === "PIC") {
    const access = await db.prepare("SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1").bind(findingId, user.id).first();
    if (!access) return { ok: false as const, status: 403 as const, message: "Anda tidak memiliki penugasan pada temuan ini" };
  }
  return { ok: true as const };
}

app.get("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const access = await canAccessFinding(c.env.DB, findingId, user);
  if (!access.ok) return c.json({ message: access.message }, access.status);
  const rows = await c.env.DB.prepare(`SELECT c.id, c.finding_id, c.action_plan_id, c.user_id, c.content, c.created_at, c.edited_at, u.nama, u.role, ap.tindakan AS action_plan_name FROM comments c JOIN users u ON u.id = c.user_id LEFT JOIN action_plans ap ON ap.id = c.action_plan_id WHERE c.finding_id = ? AND c.deleted_at IS NULL AND (c.action_plan_id IS NULL OR ap.archived_at IS NULL) ORDER BY c.created_at ASC`).bind(findingId).all();
  return c.json({ data: (rows.results || []).filter((row: any) => user.role !== "PIC" || row.action_plan_id === null || row.action_plan_id) });
});

app.post("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const body = await c.req.json<any>().catch(() => ({}));
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);
  if (content.length > 5000) return c.json({ message: "Komentar maksimal 5.000 karakter" }, 400);
  const access = await canAccessFinding(c.env.DB, findingId, user);
  if (!access.ok) return c.json({ message: access.message }, access.status);
  let planId: string | null = null;
  if (body.action_plan_id) {
    planId = String(body.action_plan_id);
    const plan = await c.env.DB.prepare("SELECT id, pic_id FROM action_plans WHERE id = ? AND finding_id = ? AND archived_at IS NULL").bind(planId, findingId).first<{id:string;pic_id:string}>();
    if (!plan) return c.json({ message: "Action Plan tidak ditemukan pada temuan ini" }, 400);
    if (user.role === "PIC" && plan.pic_id !== user.id) return c.json({ message: "Anda bukan PIC untuk Action Plan ini" }, 403);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare("INSERT INTO comments (id, finding_id, action_plan_id, user_id, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, findingId, planId, user.id, content, now, now).run();
  await writeLog(c.env.DB, user, "CREATE_COMMENT", `Menambahkan komentar pada temuan ${findingId}`);
  return c.json({ id, message: "Komentar berhasil dikirim" }, 201);
});

app.patch("/:findingId/:commentId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const commentId = c.req.param("commentId");
  const body = await c.req.json<any>().catch(() => ({}));
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);
  if (content.length > 5000) return c.json({ message: "Komentar maksimal 5.000 karakter" }, 400);
  const row = await c.env.DB.prepare("SELECT id, user_id FROM comments WHERE id = ? AND finding_id = ? AND deleted_at IS NULL").bind(commentId, findingId).first<{id:string;user_id:string}>();
  if (!row) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  if (row.user_id !== user.id && user.role !== "Admin") return c.json({ message: "Hanya penulis atau Admin yang dapat mengedit komentar" }, 403);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE comments SET content = ?, updated_at = ?, edited_at = ? WHERE id = ?").bind(content, now, now, commentId).run();
  await writeLog(c.env.DB, user, "EDIT_COMMENT", `Mengedit komentar ${commentId} pada temuan ${findingId}`);
  return c.json({ message: "Komentar diperbarui" });
});

app.delete("/:findingId/:commentId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const commentId = c.req.param("commentId");
  const row = await c.env.DB.prepare("SELECT id, user_id FROM comments WHERE id = ? AND finding_id = ? AND deleted_at IS NULL").bind(commentId, findingId).first<{id:string;user_id:string}>();
  if (!row) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  if (row.user_id !== user.id && user.role !== "Admin" && user.role !== "Auditor") return c.json({ message: "Anda tidak memiliki izin menghapus komentar ini" }, 403);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE comments SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?").bind(now, user.id, now, commentId).run();
  await writeLog(c.env.DB, user, "ARCHIVE_COMMENT", `Mengarsipkan komentar ${commentId} pada temuan ${findingId}`);
  return c.json({ message: "Komentar dihapus dari diskusi. Riwayat tetap tersimpan." });
});

export default app;
