import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";

const app = new Hono<Env>();

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

app.get("/pics", async (c) => {
  const rows = await c.env.DB.prepare("SELECT id, nama, departemen FROM users WHERE role = 'PIC' AND is_active = 1 ORDER BY nama LIMIT 200").all();
  return c.json({ data: rows.results });
});

// GET DETAIL (DENGAN EVIDENCE)
app.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  
  const finding = await c.env.DB.prepare(
    "SELECT * FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first<any>();

  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1"
    ).bind(id, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const plans = await c.env.DB.prepare(
    `SELECT ap.*, u.nama AS pic_nama FROM action_plans ap JOIN users u ON u.id = ap.pic_id WHERE ap.finding_id = ? AND ap.archived_at IS NULL`
  ).bind(id).all();

  // Ambil file bukti yang sudah diupload
  const evidence = await c.env.DB.prepare(
    "SELECT id, file_name, created_at FROM evidence_files WHERE finding_id = ?"
  ).bind(id).all();

  return c.json({ 
    data: { 
      ...finding, 
      action_plans: plans.results || [],
      evidence_files: evidence.results || [] 
    } 
  });
});

// GET LIST (DENGAN SEARCH & FILTER)
app.get("/", async (c) => {
  const user = c.get("user");
  const page = Math.max(1, Number(c.req.query("page") || 1));
  const limit = 20;
  const offset = (page - 1) * limit;

  const q = (c.req.query("q") || "").trim();
  const status = c.req.query("status") || "";
  const prioritas = c.req.query("prioritas") || "";

  const where: string[] = ["f.archived_at IS NULL"];
  const binds: unknown[] = [];

  if (q) { where.push("(f.judul LIKE ? OR f.no_laporan LIKE ? OR f.nama_pt LIKE ?)"); binds.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (status === "open") { where.push("f.status != 'Closed'"); }
  else if (status === "overdue") { where.push("EXISTS (SELECT 1 FROM action_plans ap3 WHERE ap3.finding_id = f.id AND ap3.status != 'Terverifikasi' AND ap3.target_tanggal < date('now'))"); }
  else if (status) { where.push("f.status = ?"); binds.push(status); }
  if (prioritas) { where.push("f.prioritas = ?"); binds.push(prioritas); }

  if (user.role === "PIC") {
    where.push("EXISTS (SELECT 1 FROM action_plans ap2 WHERE ap2.finding_id = f.id AND ap2.pic_id = ? AND ap2.archived_at IS NULL)");
    binds.push(user.id);
  }

  const whereSql = "WHERE " + where.join(" AND ");
  const totalRow = await runQuery(c.env.DB, `SELECT COUNT(*) AS n FROM findings f ${whereSql}`, binds).first<{ n: number }>();
  const rows = await runQuery(c.env.DB, `SELECT f.* FROM findings f ${whereSql} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`, [...binds, limit, offset]).all();

  const total = totalRow?.n ?? 0;
  return c.json({ data: rows.results, page, total, total_pages: Math.ceil(total / limit) });
});

// CREATE (MENERIMA STATUS DARI FORM)
app.post("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const b = await c.req.json<any>().catch(() => ({}));
  const judul = String(b.judul || "").trim();
  const deskripsi = String(b.deskripsi || "").trim();
  const actionPlan = String(b.action_plan || "").trim();
  const picId = String(b.pic_id || "");
  const target = String(b.target_tanggal || "");
  const findingStatus = String(b.status || "Open"); 
  
  if (!judul || !deskripsi || !actionPlan || !picId || !target || !b.no_laporan || !b.periode || !b.nama_pt) {
    return c.json({ message: "Semua field wajib harus diisi" }, 400);
  }

  const now = new Date().toISOString();
  const findingId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const nomor = `TMP-${Date.now().toString().slice(-6)}`;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO findings (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(findingId, nomor, b.no_laporan, b.periode, b.nama_pt, judul, deskripsi, actionPlan, b.prioritas||"Sedang", b.tipe_risiko||"Operasional", b.nilai_temuan||0, findingStatus, user.id, now),
    c.env.DB.prepare(
      `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at)
       VALUES (?, ?, 'Tindak lanjut', 'Korektif', ?, ?, 'Belum Jalan', ?)`
    ).bind(planId, findingId, picId, target, now)
  ]);

  await writeLog(c.env.DB, user, "CREATE_FINDING", `Membuat temuan: ${judul} (${nomor})`);
  return c.json({ id: findingId, nomor }, 201);
});

// EDIT (MENERIMA STATUS)
app.patch("/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const id = c.req.param("id");
  const b = await c.req.json<any>().catch(() => ({}));
  
  await c.env.DB.prepare(
    `UPDATE findings SET judul=?, deskripsi=?, action_plan=?, prioritas=?, tipe_risiko=?, nilai_temuan=?, status=? WHERE id=?`
  ).bind(b.judul, b.deskripsi, b.action_plan, b.prioritas, b.tipe_risiko, b.nilai_temuan, b.status, id).run();

  await writeLog(c.env.DB, user, "EDIT_FINDING", `Mengedit temuan ID: ${id}`);
  return c.json({ message: "Temuan diupdate" });
});

// DELETE
app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang bisa menghapus" }, 403);

  const id = c.req.param("id");
  const now = new Date().toISOString();
  
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE findings SET archived_at = ? WHERE id = ?").bind(now, id),
    c.env.DB.prepare("UPDATE action_plans SET archived_at = ? WHERE finding_id = ?").bind(now, id)
  ]);

  await writeLog(c.env.DB, user, "DELETE_FINDING", `Mengarsipkan temuan ID: ${id}`);
  return c.json({ message: "Temuan dihapus" });
});

export default app;