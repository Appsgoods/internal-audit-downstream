import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auditLogStatement, auditLogStatementAfterChange } from "../lib/audit";
import { syncFindingStatusStatement } from "../lib/finding-status";
import { notifyUserStatement } from "../lib/notifications";
import { isValidDate } from "../lib/validation";

const app = new Hono<Env>();

function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

app.get("/pics", async (c) => {
  if (c.get("user").role === "PIC") {
    return c.json({ message: "Direktori PIC hanya tersedia untuk Admin dan Auditor" }, 403);
  }
  const rows = await c.env.DB.prepare("SELECT id, nama, email, departemen FROM users WHERE role = 'PIC' AND is_active = 1 AND is_deleted = 0 ORDER BY nama LIMIT 200").all();
  return c.json({ data: rows.results });
});

app.get("/archived", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin" && user.role !== "Auditor") {
    return c.json({ message: "Hanya Admin dan Auditor yang dapat melihat temuan terarsip" }, 403);
  }
  const requestedPage = Number(c.req.query("page") || 1);
  const query = (c.req.query("q") || "").trim();
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }
  if (query.length > 200) return c.json({ message: "Pencarian maksimal 200 karakter" }, 400);

  const filter = query
    ? "AND (f.judul LIKE ? OR f.nama_pt LIKE ? OR f.no_laporan LIKE ?)"
    : "";
  const search = query ? [`%${query}%`, `%${query}%`, `%${query}%`] : [];
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM findings f WHERE f.archived_at IS NOT NULL ${filter}`
  ).bind(...search).first<{ n: number }>();
  const total = totalRow?.n ?? 0;
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const rows = await c.env.DB.prepare(
    `SELECT f.id, f.judul, f.no_laporan, f.periode, f.nama_pt, f.prioritas,
            f.status, f.created_at, f.archived_at
     FROM findings f
     WHERE f.archived_at IS NOT NULL ${filter}
     ORDER BY f.archived_at DESC, f.judul
     LIMIT ? OFFSET ?`
  ).bind(...search, pageSize, (page - 1) * pageSize).all();
  return c.json({ data: rows.results ?? [], page, total, total_pages: totalPages });
});

app.post("/:id/restore", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin" && user.role !== "Auditor") {
    return c.json({ message: "Hanya Admin dan Auditor yang dapat memulihkan temuan" }, 403);
  }
  const id = c.req.param("id");
  const finding = await c.env.DB.prepare(
    "SELECT id, judul, archived_at FROM findings WHERE id = ? AND archived_at IS NOT NULL"
  ).bind(id).first<{ id: string; judul: string; archived_at: string }>();
  if (!finding) return c.json({ message: "Temuan terarsip tidak ditemukan" }, 404);

  const now = new Date().toISOString();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE findings SET archived_at = NULL, updated_at = ? WHERE id = ? AND archived_at = ?"
    ).bind(now, id, finding.archived_at),
    auditLogStatementAfterChange(
      c.env.DB,
      user,
      "RESTORE_FINDING",
      `Memulihkan temuan "${finding.judul}" beserta tindak lanjut yang ikut terarsip.`
    ),
    c.env.DB.prepare(
      `UPDATE action_plans SET archived_at = NULL, updated_at = ?
       WHERE finding_id = ? AND archived_at = ?
         AND EXISTS (
           SELECT 1 FROM findings
           WHERE id = ? AND archived_at IS NULL AND updated_at = ?
         )`
    ).bind(now, id, finding.archived_at, id, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Temuan berubah bersamaan; muat ulang lalu coba lagi" }, 409);
  }
  return c.json({ message: "Temuan dan tindak lanjut yang ikut terarsip berhasil dipulihkan" });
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

  const picPlanFilter = user.role === "PIC" ? "AND ap.pic_id = ?" : "";
  const planBinds = user.role === "PIC" ? [id, user.id] : [id];
  const plans = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.tindakan, 'Tindak Lanjut' AS jenis, ap.pic_id,
            ap.target_tanggal, ap.status, ap.verified_by, ap.verified_at,
            ap.verification_note, ap.created_at, ap.updated_at, ap.archived_at,
            (SELECT COUNT(*) FROM evidence_files ef WHERE ef.action_plan_id = ap.id) AS evidence_count,
            CASE WHEN u.is_deleted = 1 THEN 'PIC dihapus' ELSE u.nama END AS pic_nama,
            CASE WHEN u.is_deleted = 1 THEN NULL ELSE u.email END AS pic_email,
            CASE WHEN ap.status = 'Belum Jalan'
              AND NOT EXISTS (SELECT 1 FROM evidence_files ef WHERE ef.action_plan_id = ap.id)
              AND NOT EXISTS (SELECT 1 FROM comments cm WHERE cm.action_plan_id = ap.id)
              AND NOT EXISTS (
                SELECT 1 FROM action_plan_activities apa
                WHERE apa.action_plan_id = ap.id AND apa.activity_type != 'CREATED'
              )
              THEN 1 ELSE 0 END AS can_archive
     FROM action_plans ap JOIN users u ON u.id = ap.pic_id
     WHERE ap.finding_id = ? AND ap.archived_at IS NULL ${picPlanFilter}`
  ).bind(...planBinds).all();

  const picEvidenceFilter = user.role === "PIC" ? "AND ap.pic_id = ?" : "";
  const evidenceBinds = user.role === "PIC" ? [id, user.id] : [id];
  const evidence = await c.env.DB.prepare(
    `SELECT ef.id, ef.action_plan_id, ef.file_name, ef.created_at FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     WHERE ef.finding_id = ? AND ap.archived_at IS NULL ${picEvidenceFilter}`
  ).bind(...evidenceBinds).all();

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
  const requestedPage = Number(c.req.query("page") || 1);
  const limit = 20;
  let page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const q = (c.req.query("q") || "").trim();
  const status = c.req.query("status") || "";
  const prioritas = c.req.query("prioritas") || "";
  if (q.length > 200) return c.json({ message: "Pencarian maksimal 200 karakter" }, 400);
  if (status && !["open", "overdue", "Open", "In Progress", "Menunggu Verifikasi", "Perlu Perbaikan", "Closed"].includes(status)) {
    return c.json({ message: "Filter status tidak valid" }, 400);
  }
  if (prioritas && !["Tinggi", "Sedang", "Rendah"].includes(prioritas)) {
    return c.json({ message: "Filter prioritas tidak valid" }, 400);
  }

  const where: string[] = ["f.archived_at IS NULL"];
  const binds: unknown[] = [];

  if (q) {
    const picSearchFilter = user.role === "PIC" ? "AND aps.pic_id = ?" : "";
    where.push(`(f.judul LIKE ? OR f.no_laporan LIKE ? OR f.nama_pt LIKE ? OR EXISTS (
      SELECT 1 FROM action_plans aps JOIN users us ON us.id = aps.pic_id
      WHERE aps.finding_id = f.id AND aps.archived_at IS NULL
        ${picSearchFilter} AND (us.nama LIKE ? OR us.email LIKE ?)
    ))`);
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
    if (user.role === "PIC") binds.push(user.id);
    binds.push(`%${q}%`, `%${q}%`);
  }
  if (status === "open") { where.push("f.status != 'Closed'"); }
  else if (status === "overdue") { where.push("EXISTS (SELECT 1 FROM action_plans ap3 WHERE ap3.finding_id = f.id AND ap3.archived_at IS NULL AND ap3.status != 'Terverifikasi' AND ap3.target_tanggal < date('now'))"); }
  else if (status) { where.push("f.status = ?"); binds.push(status); }
  if (prioritas) { where.push("f.prioritas = ?"); binds.push(prioritas); }

  if (user.role === "PIC") {
    where.push("EXISTS (SELECT 1 FROM action_plans ap2 WHERE ap2.finding_id = f.id AND ap2.pic_id = ? AND ap2.archived_at IS NULL)");
    binds.push(user.id);
  }

  const whereSql = "WHERE " + where.join(" AND ");
  const picPlanFilter = user.role === "PIC" ? "AND ap.pic_id = ?" : "";
  const picPlanBinds = user.role === "PIC" ? [user.id] : [];
  const totalRow = await runQuery(c.env.DB, `SELECT COUNT(*) AS n FROM findings f ${whereSql}`, binds).first<{ n: number }>();
  const total = totalRow?.n ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  page = Math.min(page, totalPages);
  const offset = (page - 1) * limit;
  const rows = await runQuery(
    c.env.DB,
    `SELECT f.*,
            (SELECT COUNT(*) FROM action_plans ap
             WHERE ap.finding_id = f.id AND ap.archived_at IS NULL ${picPlanFilter}) AS action_plan_count,
            (SELECT COUNT(*) FROM action_plans ap
             WHERE ap.finding_id = f.id AND ap.archived_at IS NULL
               AND ap.status = 'Terverifikasi' ${picPlanFilter}) AS verified_action_plan_count,
            COALESCE((
              SELECT GROUP_CONCAT(pic.label, char(10))
              FROM (
                SELECT DISTINCT CASE WHEN u.is_deleted = 1
                  THEN 'PIC dihapus'
                  ELSE u.nama || ' · ' || u.email
                END AS label
                FROM action_plans ap
                JOIN users u ON u.id = ap.pic_id
                WHERE ap.finding_id = f.id AND ap.archived_at IS NULL
                  ${picPlanFilter}
                ORDER BY u.nama
              ) pic
            ), 'Belum ditugaskan') AS pic_summary
     FROM findings f ${whereSql}
     ORDER BY f.created_at DESC LIMIT ? OFFSET ?`,
    [
      ...picPlanBinds,
      ...picPlanBinds,
      ...picPlanBinds,
      ...binds,
      limit,
      offset,
    ]
  ).all();

  return c.json({ data: rows.results, page, total, total_pages: totalPages });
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
  const noLaporan = String(b.no_laporan || "").trim();
  const periode = String(b.periode || "").trim();
  const namaPt = String(b.nama_pt || "").trim();
  const prioritas = String(b.prioritas || "Sedang");
  const tipeRisiko = String(b.tipe_risiko || "Operasional").trim();
  const nilaiTemuan = Number(b.nilai_temuan || 0);
  if (!judul || !deskripsi || !actionPlan || !picId || !target || !noLaporan || !periode || !namaPt) {
    return c.json({ message: "Semua field wajib harus diisi" }, 400);
  }
  if (judul.length > 300 || deskripsi.length > 10000 || actionPlan.length > 5000) {
    return c.json({ message: "Panjang judul, deskripsi, atau action plan melebihi batas" }, 400);
  }
  if (noLaporan.length > 100 || periode.length > 100 || namaPt.length > 200 || tipeRisiko.length > 100) {
    return c.json({ message: "Panjang nomor laporan, periode, PT, atau tipe risiko melebihi batas" }, 400);
  }
  if (!isValidDate(target)) return c.json({ message: "Target tanggal tidak valid" }, 400);
  if (!["Tinggi", "Sedang", "Rendah"].includes(prioritas)) {
    return c.json({ message: "Prioritas tidak valid" }, 400);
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
  const activityId = crypto.randomUUID();
  const nomor = `IA-DS-${new Date().getUTCFullYear()}-${crypto.randomUUID().toUpperCase()}`;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO findings (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(findingId, nomor, noLaporan, periode, namaPt, judul, deskripsi, actionPlan, prioritas, tipeRisiko, nilaiTemuan, "Open", user.id, now),
    c.env.DB.prepare(
      `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at)
       -- Keep the legacy D1 constraint while presenting one category to users.
       VALUES (?, ?, 'Tindak lanjut', 'Korektif', ?, ?, 'Belum Jalan', ?)`
    ).bind(planId, findingId, picId, target, now),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
       VALUES (?, ?, ?, ?, 'CREATED', ?, ?)`
    ).bind(activityId, planId, user.id, user.role, JSON.stringify({ status: "Belum Jalan" }), now),
    syncFindingStatusStatement(c.env.DB, findingId, now),
    auditLogStatement(c.env.DB, user, "CREATE_FINDING", `Membuat temuan: ${judul} (${nomor})`),
    notifyUserStatement(c.env.DB, {
      recipientId: picId,
      actor: user,
      findingId,
      actionPlanId: planId,
      type: "ACTION_ASSIGNED",
      title: "Tindak lanjut baru ditugaskan",
      message: `Anda mendapat tindak lanjut untuk temuan: ${judul}`,
      createdAt: now,
      activityId,
    }),
  ]);

  return c.json({ id: findingId, nomor }, 201);
});

// EDIT (MENERIMA STATUS)
app.patch("/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const id = c.req.param("id");
  const b = await c.req.json<any>().catch(() => ({}));
  if (b.status !== undefined) {
    return c.json({ message: "Status temuan mengikuti status tindak lanjut dan tidak dapat diubah manual" }, 400);
  }

  const existing = await c.env.DB.prepare(
    "SELECT id, judul FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first<{ id: string; judul: string }>();
  if (!existing) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  const updates: string[] = [];
  const binds: unknown[] = [];
  const stringFields: Array<[string, string, number]> = [
    ["no_laporan", "no_laporan", 100],
    ["periode", "periode", 100],
    ["nama_pt", "nama_pt", 200],
    ["judul", "judul", 300],
    ["deskripsi", "deskripsi", 10000],
    ["action_plan", "action_plan", 5000],
    ["tipe_risiko", "tipe_risiko", 100],
  ];
  for (const [field, column, maxLength] of stringFields) {
    if (b[field] !== undefined) {
      const value = String(b[field]).trim();
      if (!value || value.length > maxLength) {
        return c.json({ message: `${field} wajib diisi dan maksimal ${maxLength} karakter` }, 400);
      }
      updates.push(`${column} = ?`);
      binds.push(value);
    }
  }
  if (b.prioritas !== undefined) {
    if (!["Tinggi", "Sedang", "Rendah"].includes(b.prioritas)) {
      return c.json({ message: "Prioritas tidak valid" }, 400);
    }
    updates.push("prioritas = ?");
    binds.push(b.prioritas);
  }
  if (b.nilai_temuan !== undefined) {
    const nilaiTemuan = Number(b.nilai_temuan);
    if (!Number.isFinite(nilaiTemuan) || nilaiTemuan < 0) {
      return c.json({ message: "Nilai temuan harus berupa angka nol atau lebih" }, 400);
    }
    updates.push("nilai_temuan = ?");
    binds.push(nilaiTemuan);
  }
  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE findings SET ${updates.join(", ")}, updated_at = ?
       WHERE id = ? AND archived_at IS NULL`
    ).bind(...binds, new Date().toISOString(), id),
    auditLogStatementAfterChange(c.env.DB, user, "EDIT_FINDING", `Mengedit temuan "${existing.judul}"`),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Temuan berubah bersamaan; muat ulang lalu coba lagi" }, 409);
  }
  return c.json({ message: "Temuan diupdate" });
});

// DELETE
app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang bisa menghapus" }, 403);

  const id = c.req.param("id");
  const now = new Date().toISOString();
  
  const finding = await c.env.DB.prepare(
    "SELECT id, nomor, judul FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first<{ id: string; nomor: string; judul: string }>();
  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE findings SET archived_at = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL"
    ).bind(now, now, id),
    auditLogStatementAfterChange(c.env.DB, user, "ARCHIVE_FINDING", `Mengarsipkan temuan "${finding.judul}" (${finding.nomor})`),
    c.env.DB.prepare(
      `UPDATE action_plans SET archived_at = ?, updated_at = ?
       WHERE finding_id = ? AND archived_at IS NULL
         AND EXISTS (SELECT 1 FROM findings WHERE id = ? AND archived_at = ?)`
    ).bind(now, now, id, id, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Temuan berubah bersamaan; muat ulang lalu coba lagi" }, 409);
  }

  return c.json({ message: "Temuan dihapus" });
});

export default app;