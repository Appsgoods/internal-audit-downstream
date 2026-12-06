import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { isValidDate } from "../lib/validation";

const app = new Hono<Env>();
const FINDING_STATUSES = ["Open", "In Progress", "Menunggu Verifikasi", "Perlu Perbaikan", "Closed"];
const PRIORITIES = ["Tinggi", "Sedang", "Rendah"];
const RISK_TYPES = ["Risiko Kepatuhan", "Risiko Keuangan", "Risiko Legal", "Risiko Operasional", "Operasional"];

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

app.get("/pics", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, departemen FROM users WHERE role = 'PIC' AND is_active = 1 ORDER BY nama LIMIT 200"
  ).all();
  return c.json({ data: rows.results });
});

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
    "SELECT ap.*, u.nama AS pic_nama FROM action_plans ap JOIN users u ON u.id = ap.pic_id WHERE ap.finding_id = ? AND ap.archived_at IS NULL"
  ).bind(id).all();
  const evidence = await c.env.DB.prepare(
    "SELECT id, file_name, created_at FROM evidence_files WHERE finding_id = ? ORDER BY created_at DESC"
  ).bind(id).all();

  return c.json({ data: { ...finding, action_plans: plans.results || [], evidence_files: evidence.results || [] } });
});

app.get("/", async (c) => {
  const user = c.get("user");
  const requestedPage = Number(c.req.query("page") || 1);
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.floor(requestedPage)) : 1;
  const limit = 20;
  const offset = (page - 1) * limit;
  const q = (c.req.query("q") || "").trim().slice(0, 150);
  const status = c.req.query("status") || "";
  const prioritas = c.req.query("prioritas") || "";
  const where: string[] = ["f.archived_at IS NULL"];
  const binds: unknown[] = [];

  if (q) {
    where.push("(f.judul LIKE ? OR f.no_laporan LIKE ? OR f.nama_pt LIKE ?)");
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (status === "open") where.push("f.status != 'Closed'");
  else if (status === "overdue") {
    where.push("EXISTS (SELECT 1 FROM action_plans ap3 WHERE ap3.finding_id = f.id AND ap3.archived_at IS NULL AND ap3.status != 'Terverifikasi' AND ap3.target_tanggal < date('now'))");
  } else if (status) {
    if (!FINDING_STATUSES.includes(status)) return c.json({ message: "Filter status tidak valid" }, 400);
    where.push("f.status = ?");
    binds.push(status);
  }
  if (prioritas) {
    if (!PRIORITIES.includes(prioritas)) return c.json({ message: "Filter prioritas tidak valid" }, 400);
    where.push("f.prioritas = ?");
    binds.push(prioritas);
  }
  if (user.role === "PIC") {
    where.push("EXISTS (SELECT 1 FROM action_plans ap2 WHERE ap2.finding_id = f.id AND ap2.pic_id = ? AND ap2.archived_at IS NULL)");
    binds.push(user.id);
  }

  const whereSql = "WHERE " + where.join(" AND ");
  const totalRow = await runQuery(c.env.DB, `SELECT COUNT(*) AS n FROM findings f ${whereSql}`, binds).first<{ n: number }>();
  const rows = await runQuery(
    c.env.DB,
    `SELECT f.* FROM findings f ${whereSql} ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
    [...binds, limit, offset]
  ).all();
  const total = totalRow?.n ?? 0;
  return c.json({ data: rows.results, page, total, total_pages: Math.ceil(total / limit) });
});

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
  const noLaporan = String(b.no_laporan || "").trim();
  const periode = String(b.periode || "").trim();
  const namaPt = String(b.nama_pt || "").trim();
  const prioritas = String(b.prioritas || "Sedang");
  const tipeRisiko = String(b.tipe_risiko || "Operasional");
  const nilaiTemuan = Number(b.nilai_temuan || 0);

  if (!judul || !deskripsi || !actionPlan || !picId || !target || !noLaporan || !periode || !namaPt) {
    return c.json({ message: "Semua field wajib harus diisi" }, 400);
  }
  if (!isValidDate(target)) return c.json({ message: "Tanggal target tidak valid" }, 400);
  if (!FINDING_STATUSES.includes(findingStatus) || findingStatus === "Closed") {
    return c.json({ message: "Temuan baru tidak dapat langsung berstatus Closed" }, 400);
  }
  if (!PRIORITIES.includes(prioritas) || !RISK_TYPES.includes(tipeRisiko)) {
    return c.json({ message: "Klasifikasi risiko atau prioritas tidak valid" }, 400);
  }
  if (!Number.isFinite(nilaiTemuan) || nilaiTemuan < 0) {
    return c.json({ message: "Nilai temuan harus berupa angka nol atau lebih" }, 400);
  }

  const pic = await c.env.DB.prepare(
    "SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1"
  ).bind(picId).first();
  if (!pic) return c.json({ message: "PIC tidak ditemukan atau tidak aktif" }, 400);

  const now = new Date().toISOString();
  const findingId = crypto.randomUUID();
  const planId = crypto.randomUUID();
  const nomor = `IA-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO findings (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(findingId, nomor, noLaporan, periode, namaPt, judul, deskripsi, actionPlan, prioritas, tipeRisiko, nilaiTemuan, findingStatus, user.id, now, now),
    c.env.DB.prepare(
      `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at, updated_at)
       VALUES (?, ?, ?, 'Korektif', ?, ?, 'Belum Jalan', ?, ?)`
    ).bind(planId, findingId, actionPlan, picId, target, now, now),
  ]);

  await writeLog(c.env.DB, user, "CREATE_FINDING", `Membuat temuan: ${judul} (${nomor})`);
  return c.json({ id: findingId, nomor }, 201);
});

app.patch("/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);
  const id = c.req.param("id");
  const b = await c.req.json<any>().catch(() => ({}));
  const existing = await c.env.DB.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first();
  if (!existing) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  const allowed: Record<string, string> = {
    judul: "judul",
    deskripsi: "deskripsi",
    action_plan: "action_plan",
    no_laporan: "no_laporan",
    periode: "periode",
    nama_pt: "nama_pt",
    prioritas: "prioritas",
    tipe_risiko: "tipe_risiko",
    nilai_temuan: "nilai_temuan",
    status: "status",
  };
  const updates: string[] = [];
  const binds: unknown[] = [];
  for (const [key, column] of Object.entries(allowed)) {
    if (b[key] === undefined) continue;
    let value: unknown = b[key];
    if (["judul", "deskripsi", "action_plan", "no_laporan", "periode", "nama_pt"].includes(key)) {
      value = String(value).trim();
      if (!value) return c.json({ message: `${key} tidak boleh kosong` }, 400);
    }
    if (key === "prioritas" && !PRIORITIES.includes(String(value))) return c.json({ message: "Prioritas tidak valid" }, 400);
    if (key === "tipe_risiko" && !RISK_TYPES.includes(String(value))) return c.json({ message: "Tipe risiko tidak valid" }, 400);
    if (key === "nilai_temuan") {
      value = Number(value);
      if (!Number.isFinite(value) || Number(value) < 0) return c.json({ message: "Nilai temuan tidak valid" }, 400);
    }
    if (key === "status") {
      if (!FINDING_STATUSES.includes(String(value))) return c.json({ message: "Status tidak valid" }, 400);
      if (value === "Closed") {
        const counts = await c.env.DB.prepare(
          `SELECT COUNT(*) AS total,
                  SUM(CASE WHEN status = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified
           FROM action_plans WHERE finding_id = ? AND archived_at IS NULL`
        ).bind(id).first<{ total: number; verified: number | null }>();
        if (!counts || counts.total === 0 || counts.verified !== counts.total) {
          return c.json({ message: "Temuan belum dapat ditutup. Seluruh action plan harus diverifikasi auditor." }, 409);
        }
      }
    }
    updates.push(`${column} = ?`);
    binds.push(value);
  }
  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  updates.push("updated_at = ?");
  binds.push(new Date().toISOString(), id);
  await c.env.DB.prepare(`UPDATE findings SET ${updates.join(", ")} WHERE id = ?`).bind(...binds).run();
  await writeLog(c.env.DB, user, "EDIT_FINDING", `Mengedit temuan ID: ${id}`);
  return c.json({ message: "Temuan diupdate" });
});

app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang bisa menghapus" }, 403);
  const id = c.req.param("id");
  const now = new Date().toISOString();
  const exists = await c.env.DB.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first();
  if (!exists) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE findings SET archived_at = ?, updated_at = ? WHERE id = ?").bind(now, now, id),
    c.env.DB.prepare("UPDATE action_plans SET archived_at = ?, updated_at = ? WHERE finding_id = ? AND archived_at IS NULL").bind(now, now, id),
  ]);
  await writeLog(c.env.DB, user, "ARCHIVE_FINDING", `Mengarsipkan temuan ID: ${id}`);
  return c.json({ message: "Temuan diarsipkan" });
});

export default app;
