import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { isValidDate } from "../lib/validation";

const app = new Hono<Env>();

// Helper: jalankan prepared statement, bind hanya jika ada parameter.
// Ini mencegah error D1 saat .bind() dipanggil tanpa argumen.
function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

// Helper: cek apakah PIC punya akses ke temuan ini
async function picHasAccess(db: D1Database, userId: string, findingId: string) {
  const row = await db
    .prepare(
      "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1"
    )
    .bind(findingId, userId)
    .first();
  return !!row;
}

// GET /api/findings/pics — daftar PIC aktif untuk form buat temuan
app.get("/pics", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, departemen FROM users WHERE role = 'PIC' AND is_active = 1 ORDER BY nama LIMIT 200"
  ).all();
  return c.json({ data: rows.results });
});

// GET /api/findings/:id — detail temuan + action plan
app.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");

  const finding = await c.env.DB.prepare(
    "SELECT * FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first<any>();

  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  // Bab 5: PIC tidak boleh akses ID orang lain
  if (user.role === "PIC" && !(await picHasAccess(c.env.DB, user.id, id))) {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const plans = await c.env.DB.prepare(
    `SELECT ap.*, u.nama AS pic_nama
     FROM action_plans ap
     JOIN users u ON u.id = ap.pic_id
     WHERE ap.finding_id = ? AND ap.archived_at IS NULL
     ORDER BY ap.created_at`
  ).bind(id).all();

  return c.json({ data: { ...finding, action_plans: plans.results } });
});

// GET /api/findings — daftar + search + filter + pagination
app.get("/", async (c) => {
  const user = c.get("user");
  const page = Math.max(1, Number(c.req.query("page") || 1));
  const limit = 20; // Bab 12: max 20 per halaman
  const offset = (page - 1) * limit;

  const q = (c.req.query("q") || "").trim();
  const status = c.req.query("status") || "";
  const prioritas = c.req.query("prioritas") || "";
  const picId = c.req.query("pic_id") || "";
  const bulan = c.req.query("bulan") || ""; // format YYYY-MM

  const where: string[] = ["f.archived_at IS NULL"];
  const binds: unknown[] = [];

  if (q) { where.push("f.judul LIKE ?"); binds.push(`%${q}%`); }
  if (status === "open") {
  where.push("f.status != 'Closed'");
} else if (status === "overdue") {
  where.push(
    "EXISTS (SELECT 1 FROM action_plans ap3 WHERE ap3.finding_id = f.id AND ap3.archived_at IS NULL AND ap3.status != 'Terverifikasi' AND ap3.target_tanggal < date('now'))"
  );
} else if (status) {
  where.push("f.status = ?");
  binds.push(status);
}
  if (prioritas) { where.push("f.prioritas = ?"); binds.push(prioritas); }
  if (bulan) { where.push("SUBSTR(f.created_at, 1, 7) = ?"); binds.push(bulan); }

  // Bab 5: filter PIC wajib di backend
  if (user.role === "PIC") {
    where.push(
      "EXISTS (SELECT 1 FROM action_plans ap2 WHERE ap2.finding_id = f.id AND ap2.pic_id = ? AND ap2.archived_at IS NULL)"
    );
    binds.push(user.id);
  } else if (picId) {
    where.push(
      "EXISTS (SELECT 1 FROM action_plans ap2 WHERE ap2.finding_id = f.id AND ap2.pic_id = ? AND ap2.archived_at IS NULL)"
    );
    binds.push(picId);
  }

  const whereSql = "WHERE " + where.join(" AND ");

  const totalRow = await runQuery(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM findings f ${whereSql}`,
    binds
  ).first<{ n: number }>();

  const rows = await runQuery(
    c.env.DB,
    `SELECT f.id, f.nomor, f.judul, f.prioritas, f.status, f.created_at
     FROM findings f ${whereSql}
     ORDER BY
       CASE f.prioritas WHEN 'Tinggi' THEN 1 WHEN 'Sedang' THEN 2 ELSE 3 END,
       f.created_at DESC
     LIMIT ? OFFSET ?`,
    [...binds, limit, offset]
  ).all();

  const total = totalRow?.n ?? 0;
  return c.json({
    data: rows.results,
    page,
    limit,
    total,
    total_pages: Math.ceil(total / limit),
  });
});

// POST /api/findings — buat temuan + action plan pertama (Admin/Auditor)
app.post("/", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin" && user.role !== "Auditor") {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const body = await c.req.json<any>().catch(() => ({}));
  const judul = String(body.judul || "").trim();
  const deskripsi = String(body.deskripsi || "").trim();
  const picId = String(body.pic_id || "").trim();
  const target = String(body.target_tanggal || "").trim();

  if (!judul || !deskripsi || !picId || !target) {
    return c.json(
      { message: "Judul, deskripsi, PIC, dan target tanggal wajib diisi" },
      400
    );
  }
  if (!isValidDate(target)) {
    return c.json({ message: "Format target tanggal harus YYYY-MM-DD" }, 400);
  }

  const pic = await c.env.DB.prepare(
    "SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1"
  ).bind(picId).first();
  if (!pic) return c.json({ message: "PIC tidak ditemukan atau tidak aktif" }, 400);

  const prioritas = ["Tinggi", "Sedang", "Rendah"].includes(body.prioritas)
    ? body.prioritas
    : "Sedang";
  const jenis = ["Korektif", "Preventif"].includes(body.jenis)
    ? body.jenis
    : "Korektif";
  const tindakan =
    String(body.tindakan || "").trim() || `Tindak lanjut atas temuan: ${judul}`;
  const faktor = body.faktor_penyebab ? String(body.faktor_penyebab).trim() : null;
  const risiko = body.indikasi_risiko ? String(body.indikasi_risiko).trim() : null;
  const rekomendasi = body.rekomendasi ? String(body.rekomendasi).trim() : null;

  const now = new Date().toISOString();

  // Retry nomor TMP-XXX untuk antisipasi duplikasi jika auditor bersamaan
  for (let attempt = 0; attempt < 5; attempt++) {
    const seq = await c.env.DB.prepare(
      "SELECT COALESCE(MAX(CAST(SUBSTR(nomor, 5) AS INTEGER)), 0) + 1 AS n FROM findings"
    ).first<{ n: number }>();
    const nomor = `TMP-${String(seq?.n ?? 1).padStart(3, "0")}`;

    const findingId = crypto.randomUUID();
    const planId = crypto.randomUUID();

    try {
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO findings
             (id, nomor, judul, deskripsi, faktor_penyebab, indikasi_risiko, rekomendasi, prioritas, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', ?, ?)`
        ).bind(findingId, nomor, judul, deskripsi, faktor, risiko, rekomendasi, prioritas, user.id, now),
        c.env.DB.prepare(
          `INSERT INTO action_plans
             (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'Belum Jalan', ?)`
        ).bind(planId, findingId, tindakan, jenis, picId, target, now),
      ]);

      return c.json({ id: findingId, nomor }, 201);
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg.includes("UNIQUE constraint failed: findings.nomor") && attempt < 4) {
        continue; // coba nomor berikutnya
      }
      throw e;
    }
  }

  return c.json({ message: "Gagal membuat nomor temuan, silakan coba lagi" }, 500);
});

// PATCH /api/findings/:id — edit temuan (Admin/Auditor)
app.patch("/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin" && user.role !== "Auditor") {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));

  const existing = await c.env.DB.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first();
  if (!existing) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  // Bab 8.1: Closed hanya boleh jika semua action plan Terverifikasi
  if (body.status === "Closed") {
    const unverified = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM action_plans WHERE finding_id = ? AND archived_at IS NULL AND status != 'Terverifikasi'"
    ).bind(id).first<{ n: number }>();
    if ((unverified?.n ?? 0) > 0) {
      return c.json(
        { message: "Temuan hanya bisa Closed jika semua action plan sudah Terverifikasi" },
        400
      );
    }
  }

  const updates: string[] = [];
  const binds: unknown[] = [];

  for (const field of [
    "judul",
    "deskripsi",
    "faktor_penyebab",
    "indikasi_risiko",
    "rekomendasi",
  ] as const) {
    if (body[field] !== undefined) {
      const val = body[field] === null ? null : String(body[field]).trim();
      updates.push(`${field} = ?`);
      binds.push(val);
    }
  }

  if (body.prioritas !== undefined) {
    if (!["Tinggi", "Sedang", "Rendah"].includes(body.prioritas)) {
      return c.json({ message: "Prioritas tidak valid" }, 400);
    }
    updates.push("prioritas = ?");
    binds.push(body.prioritas);
  }

  if (body.status !== undefined) {
    const allowed = ["Open", "In Progress", "Menunggu Verifikasi", "Perlu Perbaikan", "Closed"];
    if (!allowed.includes(body.status)) {
      return c.json({ message: "Status tidak valid" }, 400);
    }
    updates.push("status = ?");
    binds.push(body.status);
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  binds.push(id);
  await c.env.DB.prepare(
    `UPDATE findings SET ${updates.join(", ")} WHERE id = ?`
  ).bind(...binds).run();

  return c.json({ message: "Temuan diperbarui" });
});

// PATCH /api/findings/:id/action-plans/:apId — PIC edit action plan miliknya
app.patch("/:id/action-plans/:apId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("id");
  const apId = c.req.param("apId");

  const plan = await c.env.DB.prepare(
    "SELECT * FROM action_plans WHERE id = ? AND finding_id = ? AND archived_at IS NULL"
  ).bind(apId, findingId).first<any>();

  if (!plan) return c.json({ message: "Action plan tidak ditemukan" }, 404);

  // Bab 5: PIC hanya boleh edit action plan miliknya
  if (user.role === "PIC" && plan.pic_id !== user.id) {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const body = await c.req.json<any>().catch(() => ({}));

  const updates: string[] = [];
  const binds: unknown[] = [];

  if (body.status !== undefined) {
    // Terverifikasi hanya boleh lewat endpoint verifikasi (Langkah 2)
    const allowed = ["Belum Jalan", "Jalan", "Selesai", "Perlu Perbaikan"];
    if (!allowed.includes(body.status)) {
      return c.json(
        { message: "Status tidak valid atau bukan wewenang Anda" },
        400
      );
    }
    updates.push("status = ?");
    binds.push(body.status);
  }

  if (body.tindakan !== undefined) {
    const t = String(body.tindakan).trim();
    if (!t) return c.json({ message: "Tindakan tidak boleh kosong" }, 400);
    updates.push("tindakan = ?");
    binds.push(t);
  }

  if (body.target_tanggal !== undefined) {
    const tgl = String(body.target_tanggal);
    if (!isValidDate(tgl)) {
      return c.json({ message: "Format target tanggal harus YYYY-MM-DD" }, 400);
    }
    updates.push("target_tanggal = ?");
    binds.push(tgl);
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  binds.push(apId);
  await c.env.DB.prepare(
    `UPDATE action_plans SET ${updates.join(", ")} WHERE id = ?`
  ).bind(...binds).run();

  return c.json({ message: "Action plan diperbarui" });
});

export default app;
