import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

async function canAccessFinding(db: D1Database, findingId: string, user: { id: string; role: string }) {
  const finding = await db.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(findingId).first();
  if (!finding) return { exists: false, allowed: false };
  if (user.role !== "PIC") return { exists: true, allowed: true };
  const plan = await db.prepare(
    "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1"
  ).bind(findingId, user.id).first();
  return { exists: true, allowed: !!plan };
}

app.get("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const access = await canAccessFinding(c.env.DB, findingId, user);
  if (!access.exists) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  if (!access.allowed) return c.json({ message: "Akses ditolak" }, 403);

  const rows = await c.env.DB.prepare(
    `SELECT c.id, c.finding_id, c.action_plan_id, c.user_id, c.content, c.created_at,
            u.nama, u.role
     FROM comments c
     LEFT JOIN users u ON u.id = c.user_id
     WHERE c.finding_id = ?
     ORDER BY c.created_at ASC LIMIT 500`
  ).bind(findingId).all();
  return c.json({ data: rows.results || [] });
});

app.post("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const body = await c.req.json<{ content?: string }>().catch((): { content?: string } => ({}));
  const content = String(body.content || "").trim();
  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);
  if (content.length > 5000) return c.json({ message: "Komentar maksimal 5.000 karakter" }, 400);

  const access = await canAccessFinding(c.env.DB, findingId, user);
  if (!access.exists) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  if (!access.allowed) return c.json({ message: "Akses ditolak" }, 403);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    "INSERT INTO comments (id, finding_id, action_plan_id, user_id, content, created_at) VALUES (?, ?, NULL, ?, ?, ?)"
  ).bind(id, findingId, user.id, content, now).run();

  return c.json({ id }, 201);
});

export default app;
