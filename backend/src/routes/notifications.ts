import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

app.get("/", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT n.id, n.finding_id, n.action_plan_id, n.type, n.title,
            n.message, f.judul AS finding_title, n.created_at, n.read_at
     FROM notifications n
     LEFT JOIN findings f ON f.id = n.finding_id
     WHERE n.recipient_user_id = ?
     ORDER BY n.created_at DESC
     LIMIT 30`
  ).bind(user.id).all();
  const unread = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL"
  ).bind(user.id).first<{ n: number }>();
  return c.json({ data: rows.results ?? [], unread_count: unread?.n ?? 0 });
});

app.patch("/read-all", async (c) => {
  const user = c.get("user");
  await c.env.DB.prepare(
    "UPDATE notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL"
  ).bind(new Date().toISOString(), user.id).run();
  return c.json({ message: "Notifikasi ditandai sudah dibaca" });
});

app.patch("/:id/read", async (c) => {
  const user = c.get("user");
  const result = await c.env.DB.prepare(
    `UPDATE notifications SET read_at = ?
     WHERE id = ? AND recipient_user_id = ? AND read_at IS NULL`
  ).bind(new Date().toISOString(), c.req.param("id"), user.id).run();
  if ((result.meta.changes ?? 0) === 0) {
    const exists = await c.env.DB.prepare(
      "SELECT id FROM notifications WHERE id = ? AND recipient_user_id = ?"
    ).bind(c.req.param("id"), user.id).first();
    if (!exists) return c.json({ message: "Notifikasi tidak ditemukan" }, 404);
  }
  return c.json({ message: "Notifikasi ditandai sudah dibaca" });
});

export default app;
