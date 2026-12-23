import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

// Polling ringan untuk badge lonceng: satu COUNT terindeks, tanpa memuat isi notifikasi.
// Dipakai frontend tiap menit agar kuota request/rows-read paket gratis tidak terkuras.
app.get("/unread-count", async (c) => {
  const user = c.get("user");
  const unread = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM notifications n
     WHERE n.user_id = ? AND n.is_read = 0
       AND (n.type != 'SIGNATURE_REQUEST' OR n.signature_id IS NULL OR EXISTS (
         SELECT 1 FROM document_signatures ds
         WHERE ds.id = n.signature_id AND ds.status = 'pending' AND ds.signer_user_id = ?
       ))`
  ).bind(user.id, user.id).first<{ n: number }>();
  return c.json({ unread: unread?.n ?? 0 });
});

app.get("/", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT n.id, n.finding_id, n.action_plan_id, n.type, n.title, n.message, n.link, n.is_read, n.created_at
     FROM notifications n WHERE n.user_id = ?
       AND (n.type != 'SIGNATURE_REQUEST' OR n.signature_id IS NULL OR EXISTS (
         SELECT 1 FROM document_signatures ds
         WHERE ds.id = n.signature_id AND ds.status = 'pending' AND ds.signer_user_id = ?
       ))
     ORDER BY n.created_at DESC LIMIT 50`
  ).bind(user.id, user.id).all();
  const unread = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM notifications n
     WHERE n.user_id = ? AND n.is_read = 0
       AND (n.type != 'SIGNATURE_REQUEST' OR n.signature_id IS NULL OR EXISTS (
         SELECT 1 FROM document_signatures ds
         WHERE ds.id = n.signature_id AND ds.status = 'pending' AND ds.signer_user_id = ?
       ))`
  ).bind(user.id, user.id).first<{ n: number }>();
  return c.json({ data: rows.results ?? [], unread: unread?.n ?? 0 });
});

app.patch("/read-all", async (c) => {
  const user = c.get("user");
  await c.env.DB.prepare(
    "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0"
  ).bind(user.id).run();
  return c.json({ message: "Semua notifikasi ditandai terbaca" });
});

app.patch("/:id/read", async (c) => {
  const user = c.get("user");
  const result = await c.env.DB.prepare(
    "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?"
  ).bind(c.req.param("id"), user.id).run();
  if ((result.meta?.changes ?? 0) < 1) {
    return c.json({ message: "Notifikasi tidak ditemukan" }, 404);
  }
  return c.json({ message: "Notifikasi ditandai terbaca" });
});

export default app;
