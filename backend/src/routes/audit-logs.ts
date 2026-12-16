import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";

const app = new Hono<Env>();

app.get("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const page = Math.max(1, parseInt(c.req.query("page") || "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(c.req.query("page_size") || "25", 10) || 25));
  const q = (c.req.query("q") || "").trim();
  const action = (c.req.query("action") || "").trim();

  const where: string[] = [];
  const binds: unknown[] = [];
  if (q) {
    where.push("(al.details LIKE ? OR al.user_nama LIKE ? OR al.action LIKE ? OR f.no_laporan LIKE ? OR f.judul LIKE ?)");
    const like = `%${q}%`;
    binds.push(like, like, like, like, like);
  }
  if (action) {
    where.push("al.action = ?");
    binds.push(action);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const countStmt = c.env.DB.prepare(`SELECT COUNT(*) AS n FROM audit_logs al LEFT JOIN findings f ON f.id = al.finding_id ${whereSql}`);
  const countRow = await (binds.length ? countStmt.bind(...binds) : countStmt).first<{ n: number }>();
  const total = countRow?.n ?? 0;

  const rows = await c.env.DB.prepare(
    `SELECT al.*, f.no_laporan AS finding_no_laporan, f.judul AS finding_judul
     FROM audit_logs al
     LEFT JOIN findings f ON f.id = al.finding_id
     ${whereSql}
     ORDER BY al.created_at DESC LIMIT ? OFFSET ?`
  ).bind(...binds, pageSize, (page - 1) * pageSize).all();

  const actionRows = await c.env.DB.prepare(
    "SELECT DISTINCT action FROM audit_logs ORDER BY action ASC"
  ).all<{ action: string }>();

  return c.json({
    data: rows.results ?? [],
    total,
    page,
    page_size: pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    actions: (actionRows.results ?? []).map((r) => r.action),
  });
});

// Hapus SATU catatan audit log — khusus Super Admin (role Admin).
// Penghapusan selalu dicatat sebagai satu baris baru agar koreksi tetap dapat ditelusuri.
app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat menghapus audit log" }, 403);
  const id = c.req.param("id");
  const result = await c.env.DB.prepare("DELETE FROM audit_logs WHERE id = ?").bind(id).run();
  if ((result.meta?.changes ?? 0) < 1) return c.json({ message: "Catatan audit log tidak ditemukan" }, 404);
  await writeLog(c.env.DB, user, "AUDIT_LOG_DELETE", `Super Admin menghapus 1 catatan audit log (${id})`);
  return c.json({ message: "Catatan audit log berhasil dihapus" });
});

// Hapus KESELURUHAN audit log — khusus Super Admin, wajib konfirmasi ketik
// "HAPUS SEMUA LOG". Setelah pembersihan, sistem menulis satu catatan
// AUDIT_LOG_PURGE sebagai bukti pembersihan (bukan jejak lama yang dipulihkan).
app.delete("/", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat menghapus audit log" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  if (String(body?.confirm || "").trim() !== "HAPUS SEMUA LOG") {
    return c.json({ message: "Konfirmasi tidak valid. Ketik HAPUS SEMUA LOG untuk menghapus seluruh audit log." }, 400);
  }
  const countRow = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs").first<{ n: number }>();
  const total = countRow?.n ?? 0;
  await c.env.DB.prepare("DELETE FROM audit_logs").run();
  await writeLog(
    c.env.DB, user, "AUDIT_LOG_PURGE",
    `Super Admin menghapus seluruh audit log (${total} catatan). Catatan pembersihan ini dibuat otomatis oleh sistem.`
  );
  return c.json({ message: `Seluruh audit log berhasil dihapus (${total} catatan). Satu catatan pembersihan tercatat sebagai bukti.`, deleted: total });
});

export default app;
