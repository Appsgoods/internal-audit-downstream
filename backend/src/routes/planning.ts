import { Hono, type Context } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { getBrandingSettings } from "../lib/branding";
import { renderTemplateText, templateLinesToChecklist } from "../lib/template-render";
import { createNotification } from "../lib/notifications";
import { isValidDate } from "../lib/validation";
import { demoCreatorCondition, demoFlag, isDemoActor } from "../lib/demo-scope";
import { canonicalRole } from "../lib/access-control";
import {
  MAX_CUSTOM_FIELDS_PER_ASSIGNMENT,
  normalizeFieldList,
  validateCustomField,
} from "../lib/custom-fields";

const app = new Hono<Env>();
const writeRoles = allow("Admin", "Auditor");

// Perencanaan audit bersifat global. Akun demo hanya membaca data dunianya;
// mutasi dari akun demo ditolak agar tidak mengubah rencana asli.
app.use("*", async (c, next) => {
  const user = c.get("user");
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && isDemoActor(user)) {
    return c.json({ message: "Akun demo tidak dapat mengubah data perencanaan audit" }, 403);
  }
  if (mutating && canonicalRole(user) === "admin") {
    return c.json({ message: "Admin Sistem tidak dapat mengubah data perencanaan audit" }, 403);
  }
  await next();
});

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function optionalText(value: unknown, max: number): string | null {
  const cleaned = cleanText(value, max);
  return cleaned || null;
}

// Daftar auditor untuk dropdown penugasan (Admin & Auditor aktif).
app.get("/auditors", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, email, role FROM users WHERE role IN ('Admin', 'Auditor') AND is_active = 1 AND is_demo = ? ORDER BY nama ASC LIMIT 500"
  ).bind(demoFlag(user)).all();
  return c.json({ data: rows.results });
});

// --- Audit Universe ---
app.get("/universe", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT * FROM audit_universe WHERE ${demoCreatorCondition("created_by", c.get("user"))} ORDER BY area_audit ASC, nama ASC`
  ).all();
  return c.json({ data: rows.results });
});

function sanitizeUniverse(body: Record<string, any>) {
  const errors: string[] = [];
  const nama = cleanText(body.nama, 200);
  const area = cleanText(body.area_audit, 150);
  if (!nama) errors.push("Nama objek audit wajib diisi");
  if (!area) errors.push("Area audit wajib diisi");
  const tingkat = cleanText(body.tingkat_risiko, 60) || "Sedang";
  return {
    nama,
    area_audit: area,
    tingkat_risiko: tingkat,
    prioritas: optionalText(body.prioritas, 60),
    deskripsi: optionalText(body.deskripsi, 1000),
    is_active: body.is_active === false || body.is_active === 0 ? 0 : 1,
    errors,
  };
}

app.post("/universe", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const clean = sanitizeUniverse(body);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO audit_universe (id, nama, area_audit, tingkat_risiko, prioritas, deskripsi, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, clean.nama, clean.area_audit, clean.tingkat_risiko, clean.prioritas, clean.deskripsi, clean.is_active, user.id, now, now).run();
  await writeLog(c.env.DB, user, "AUDIT_UNIVERSE_ADD", `Menambah objek audit universe: ${clean.nama} (${clean.area_audit})`);
  return c.json({ id }, 201);
});

app.put("/universe/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id, nama FROM audit_universe WHERE id = ?").bind(id).first();
  if (!existing) return c.json({ message: "Objek audit universe tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const clean = sanitizeUniverse(body);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  await c.env.DB.prepare(
    "UPDATE audit_universe SET nama = ?, area_audit = ?, tingkat_risiko = ?, prioritas = ?, deskripsi = ?, is_active = ?, updated_at = ? WHERE id = ?"
  ).bind(clean.nama, clean.area_audit, clean.tingkat_risiko, clean.prioritas, clean.deskripsi, clean.is_active, new Date().toISOString(), id).run();
  await writeLog(c.env.DB, user, "AUDIT_UNIVERSE_UPDATE", `Mengubah objek audit universe: ${clean.nama}`);
  return c.json({ id, message: "Objek audit universe berhasil diperbarui" });
});

app.delete("/universe/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT nama FROM audit_universe WHERE id = ?").bind(id).first<{ nama: string }>();
  if (!existing) return c.json({ message: "Objek audit universe tidak ditemukan" }, 404);
  const used = await c.env.DB.prepare("SELECT COUNT(*) AS c FROM audit_pkpt WHERE universe_id = ?").bind(id).first<{ c: number }>();
  if ((used?.c ?? 0) > 0) {
    return c.json({ message: "Objek universe masih dipakai rencana PKPT. Lepaskan tautannya di PKPT terlebih dahulu." }, 409);
  }
  await c.env.DB.prepare("DELETE FROM audit_universe WHERE id = ?").bind(id).run();
  await writeLog(c.env.DB, user, "AUDIT_UNIVERSE_DELETE", `Menghapus objek audit universe: ${existing.nama}`);
  return c.json({ message: "Objek audit universe berhasil dihapus" });
});

// --- PKPT (Perencanaan Audit Tahunan) ---
const PKPT_STATUSES = ["Direncanakan", "Berlangsung", "Selesai", "Ditunda"];

app.get("/pkpt", async (c) => {
  const tahun = c.req.query("tahun") || "";
  const scope = demoCreatorCondition("p.created_by", c.get("user"));
  const base = `SELECT p.*, u.nama AS universe_nama FROM audit_pkpt p LEFT JOIN audit_universe u ON u.id = p.universe_id`;
  const rows = tahun
    ? await c.env.DB.prepare(`${base} WHERE p.tahun = ? AND ${scope} ORDER BY p.jadwal_mulai ASC, p.nama ASC`).bind(Number(tahun)).all()
    : await c.env.DB.prepare(`${base} WHERE ${scope} ORDER BY p.tahun DESC, p.jadwal_mulai ASC, p.nama ASC`).all();
  return c.json({ data: rows.results });
});

function sanitizePkpt(body: Record<string, any>) {
  const errors: string[] = [];
  const tahun = Number(body.tahun);
  const nama = cleanText(body.nama, 200);
  const area = cleanText(body.area_audit, 150);
  const status = cleanText(body.status, 40) || "Direncanakan";
  if (!Number.isInteger(tahun) || tahun < 2000 || tahun > 2100) errors.push("Tahun PKPT tidak valid");
  if (!nama) errors.push("Nama rencana audit wajib diisi");
  if (!area) errors.push("Area audit wajib diisi");
  if (!PKPT_STATUSES.includes(status)) errors.push("Status PKPT tidak valid");
  const mulai = optionalText(body.jadwal_mulai, 20);
  const selesai = optionalText(body.jadwal_selesai, 20);
  if (mulai && !isValidDate(mulai)) errors.push("Tanggal mulai tidak valid");
  if (selesai && !isValidDate(selesai)) errors.push("Tanggal selesai tidak valid");
  return {
    tahun: Number.isInteger(tahun) ? tahun : 0,
    nama,
    area_audit: area,
    tujuan: optionalText(body.tujuan, 1000),
    ruang_lingkup: optionalText(body.ruang_lingkup, 1000),
    jadwal_mulai: mulai,
    jadwal_selesai: selesai,
    penanggung_jawab: optionalText(body.penanggung_jawab, 120),
    universe_id: optionalText(body.universe_id, 80),
    status,
    errors,
  };
}

async function validateUniverseRef(db: D1Database, universeId: string | null, errors: string[]) {
  if (!universeId) return;
  const exists = await db.prepare("SELECT id FROM audit_universe WHERE id = ?").bind(universeId).first();
  if (!exists) errors.push("Objek audit universe terkait tidak ditemukan");
}

app.post("/pkpt", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const clean = sanitizePkpt(body);
  await validateUniverseRef(c.env.DB, clean.universe_id ?? null, clean.errors);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO audit_pkpt (id, tahun, nama, area_audit, tujuan, ruang_lingkup, jadwal_mulai, jadwal_selesai, penanggung_jawab, status, universe_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, clean.tahun, clean.nama, clean.area_audit, clean.tujuan, clean.ruang_lingkup, clean.jadwal_mulai, clean.jadwal_selesai, clean.penanggung_jawab, clean.status, clean.universe_id ?? null, user.id, now, now).run();
  await writeLog(c.env.DB, user, "PKPT_ADD", `Menambah rencana PKPT ${clean.tahun}: ${clean.nama}`);
  return c.json({ id }, 201);
});

app.put("/pkpt/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT id, nama FROM audit_pkpt WHERE id = ?").bind(id).first();
  if (!existing) return c.json({ message: "Rencana PKPT tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const clean = sanitizePkpt(body);
  await validateUniverseRef(c.env.DB, clean.universe_id ?? null, clean.errors);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  await c.env.DB.prepare(
    `UPDATE audit_pkpt SET tahun = ?, nama = ?, area_audit = ?, tujuan = ?, ruang_lingkup = ?, jadwal_mulai = ?, jadwal_selesai = ?, penanggung_jawab = ?, status = ?, universe_id = ?, updated_at = ? WHERE id = ?`
  ).bind(clean.tahun, clean.nama, clean.area_audit, clean.tujuan, clean.ruang_lingkup, clean.jadwal_mulai, clean.jadwal_selesai, clean.penanggung_jawab, clean.status, clean.universe_id ?? null, new Date().toISOString(), id).run();
  await writeLog(c.env.DB, user, "PKPT_UPDATE", `Mengubah rencana PKPT: ${clean.nama}`);
  return c.json({ id, message: "Rencana PKPT berhasil diperbarui" });
});

app.delete("/pkpt/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT nama FROM audit_pkpt WHERE id = ?").bind(id).first<{ nama: string }>();
  if (!existing) return c.json({ message: "Rencana PKPT tidak ditemukan" }, 404);
  const used = await c.env.DB.prepare("SELECT COUNT(*) AS c FROM audit_assignments WHERE pkpt_id = ?").bind(id).first<{ c: number }>();
  if ((used?.c ?? 0) > 0) {
    return c.json({ message: "Rencana PKPT sedang dipakai penugasan audit. Ubah statusnya menjadi Ditunda/Selesai." }, 409);
  }
  await c.env.DB.prepare("DELETE FROM audit_pkpt WHERE id = ?").bind(id).run();
  await writeLog(c.env.DB, user, "PKPT_DELETE", `Menghapus rencana PKPT: ${existing.nama}`);
  return c.json({ message: "Rencana PKPT berhasil dihapus" });
});

// --- Penugasan Audit + Surat Tugas ---
const ASSIGNMENT_STATUSES = ["Aktif", "Selesai", "Dibatalkan"];

async function generateSuratTugas(
  db: D1Database,
  templateId: string,
  vars: { nomor_surat: string; judul: string; area_audit: string; auditor_nama: string; tanggal_mulai: string | null; tanggal_selesai: string | null }
): Promise<string | null> {
  const tpl = await db.prepare("SELECT konten FROM audit_templates WHERE id = ?").bind(templateId).first<{ konten: string }>();
  if (!tpl) return null;
  const branding = await getBrandingSettings(db);
  return renderTemplateText(tpl.konten, {
    perusahaan: branding.company_name || "",
    nomor_surat: vars.nomor_surat,
    judul: vars.judul,
    area_audit: vars.area_audit,
    auditor: vars.auditor_nama,
    tanggal_mulai: vars.tanggal_mulai || "",
    tanggal_selesai: vars.tanggal_selesai || "",
    tanggal: vars.tanggal_mulai || new Date().toISOString().slice(0, 10),
  });
}

app.get("/assignments", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT a.*, u.nama AS auditor_nama, p.nama AS pkpt_nama,
            (SELECT GROUP_CONCAT(nama, ', ') FROM (
               SELECT u2.nama AS nama FROM users u2 WHERE u2.id = a.auditor_id
               UNION
               SELECT u3.nama FROM audit_assignment_auditors aa JOIN users u3 ON u3.id = aa.user_id
               WHERE aa.assignment_id = a.id
             )) AS team_nama,
            (SELECT GROUP_CONCAT(id, ',') FROM (
               SELECT a2.auditor_id AS id FROM audit_assignments a2 WHERE a2.id = a.id
               UNION
               SELECT aa.user_id FROM audit_assignment_auditors aa WHERE aa.assignment_id = a.id
             )) AS team_ids
     FROM audit_assignments a
     JOIN users u ON u.id = a.auditor_id
     LEFT JOIN audit_pkpt p ON p.id = a.pkpt_id
     WHERE a.deleted_at IS NULL AND ${demoCreatorCondition("a.created_by", c.get("user"))}
     ORDER BY a.created_at DESC LIMIT 500`
  ).all();
  return c.json({ data: rows.results });
});

type AssignmentInput = {
  nomor_surat: string;
  judul: string;
  area_audit: string;
  auditor_id: string;
  pkpt_id: string | null;
  template_id: string | null;
  tanggal_mulai: string | null;
  tanggal_selesai: string | null;
  status: string;
  surat_tugas_text: string | null;
  additional_auditor_ids: string[];
};

async function validateAssignment(db: D1Database, body: Record<string, any>): Promise<{ data: AssignmentInput; errors: string[] }> {
  const errors: string[] = [];
  const data: AssignmentInput = {
    nomor_surat: cleanText(body.nomor_surat, 80),
    judul: cleanText(body.judul, 250),
    area_audit: cleanText(body.area_audit, 150),
    auditor_id: cleanText(body.auditor_id, 80),
    pkpt_id: optionalText(body.pkpt_id, 80),
    template_id: optionalText(body.template_id, 80),
    tanggal_mulai: optionalText(body.tanggal_mulai, 20),
    tanggal_selesai: optionalText(body.tanggal_selesai, 20),
    status: cleanText(body.status, 40) || "Aktif",
    surat_tugas_text: typeof body.surat_tugas_text === "string" && body.surat_tugas_text.trim()
      ? body.surat_tugas_text.slice(0, 20000)
      : null,
    additional_auditor_ids: [],
  };
  const rawAdditional: unknown[] = Array.isArray(body.additional_auditor_ids) ? body.additional_auditor_ids : [];
  data.additional_auditor_ids = [...new Set(rawAdditional.map((item) => cleanText(item, 80)).filter((item) => item && item !== data.auditor_id))].slice(0, 10);
  if (!data.nomor_surat) errors.push("Nomor surat tugas wajib diisi");
  if (!data.judul) errors.push("Judul penugasan wajib diisi");
  if (!data.area_audit) errors.push("Area audit wajib diisi");
  if (!data.auditor_id) errors.push("Auditor yang ditugaskan wajib dipilih");
  if (!ASSIGNMENT_STATUSES.includes(data.status)) errors.push("Status penugasan tidak valid");
  if (data.tanggal_mulai && !isValidDate(data.tanggal_mulai)) errors.push("Tanggal mulai tidak valid");
  if (data.tanggal_selesai && !isValidDate(data.tanggal_selesai)) errors.push("Tanggal selesai tidak valid");
  if (data.auditor_id) {
    const auditor = await db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('Admin', 'Auditor') AND is_active = 1")
      .bind(data.auditor_id).first();
    if (!auditor) errors.push("Auditor yang ditugaskan tidak ditemukan atau tidak aktif");
  }
  for (const memberId of data.additional_auditor_ids) {
    const member = await db.prepare("SELECT id FROM users WHERE id = ? AND role IN ('Admin', 'Auditor') AND is_active = 1")
      .bind(memberId).first();
    if (!member) errors.push("Salah satu anggota tim auditor tidak ditemukan atau tidak aktif");
  }
  if (data.pkpt_id) {
    const pkpt = await db.prepare("SELECT id FROM audit_pkpt WHERE id = ?").bind(data.pkpt_id).first();
    if (!pkpt) errors.push("Rencana PKPT terkait tidak ditemukan");
  }
  if (data.template_id) {
    const tpl = await db.prepare("SELECT id FROM audit_templates WHERE id = ?").bind(data.template_id).first();
    if (!tpl) errors.push("Template surat tugas tidak ditemukan");
  }
  return { data, errors };
}

app.post("/assignments", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const { data, errors } = await validateAssignment(c.env.DB, body);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);
  let suratText = data.surat_tugas_text;
  if (!suratText && data.template_id) {
    const auditorRow = await c.env.DB.prepare("SELECT nama FROM users WHERE id = ?").bind(data.auditor_id).first<{ nama: string }>();
    suratText = await generateSuratTugas(c.env.DB, data.template_id, {
      nomor_surat: data.nomor_surat,
      judul: data.judul,
      area_audit: data.area_audit,
      auditor_nama: auditorRow?.nama || "",
      tanggal_mulai: data.tanggal_mulai,
      tanggal_selesai: data.tanggal_selesai,
    });
  }
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO audit_assignments (id, pkpt_id, nomor_surat, judul, area_audit, auditor_id, tanggal_mulai, tanggal_selesai, status, template_id, surat_tugas_text, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, data.pkpt_id, data.nomor_surat, data.judul, data.area_audit, data.auditor_id, data.tanggal_mulai, data.tanggal_selesai, data.status, data.template_id, suratText, user.id, now, now).run();
  if (data.additional_auditor_ids.length) {
    await c.env.DB.batch(data.additional_auditor_ids.map((memberId) =>
      c.env.DB.prepare("INSERT OR IGNORE INTO audit_assignment_auditors (assignment_id, user_id, created_at) VALUES (?, ?, ?)")
        .bind(id, memberId, now)
    ));
  }
  const teamIds = [data.auditor_id, ...data.additional_auditor_ids].filter((memberId) => memberId !== user.id);
  for (const memberId of teamIds) {
    await createNotification(c.env.DB, {
      userId: memberId,
      type: "ASSIGNMENT",
      title: "Penugasan audit baru",
      message: `${data.nomor_surat} — ${data.judul} (area ${data.area_audit}).`,
    });
  }
  await writeLog(c.env.DB, user, "ASSIGNMENT_CREATE", `Membuat penugasan ${data.nomor_surat}: ${data.judul} (tim ${teamIds.length + (teamIds.includes(user.id) ? 0 : 1)} auditor)`);
  return c.json({ id, surat_tugas_text: suratText }, 201);
});

app.put("/assignments/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT * FROM audit_assignments WHERE id = ?")
    .bind(id).first<any>();
  if (!existing) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const { data, errors } = await validateAssignment(c.env.DB, body);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);
  let suratText = data.surat_tugas_text ?? existing.surat_tugas_text ?? null;
  if (!data.surat_tugas_text && data.template_id && data.template_id !== existing.template_id) {
    const auditorRow = await c.env.DB.prepare("SELECT nama FROM users WHERE id = ?").bind(data.auditor_id).first<{ nama: string }>();
    suratText = await generateSuratTugas(c.env.DB, data.template_id, {
      nomor_surat: data.nomor_surat,
      judul: data.judul,
      area_audit: data.area_audit,
      auditor_nama: auditorRow?.nama || "",
      tanggal_mulai: data.tanggal_mulai,
      tanggal_selesai: data.tanggal_selesai,
    }) ?? suratText;
  }
  await c.env.DB.prepare(
    `UPDATE audit_assignments SET pkpt_id = ?, nomor_surat = ?, judul = ?, area_audit = ?, auditor_id = ?, tanggal_mulai = ?, tanggal_selesai = ?, status = ?, template_id = ?, surat_tugas_text = ?, updated_at = ? WHERE id = ?`
  ).bind(data.pkpt_id, data.nomor_surat, data.judul, data.area_audit, data.auditor_id, data.tanggal_mulai, data.tanggal_selesai, data.status, data.template_id, suratText, new Date().toISOString(), id).run();
  const nowTeam = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM audit_assignment_auditors WHERE assignment_id = ?").bind(id),
    ...data.additional_auditor_ids.map((memberId) =>
      c.env.DB.prepare("INSERT OR IGNORE INTO audit_assignment_auditors (assignment_id, user_id, created_at) VALUES (?, ?, ?)")
        .bind(id, memberId, nowTeam)
    ),
  ]);
  await writeLog(c.env.DB, user, "ASSIGNMENT_UPDATE", `Mengubah penugasan ${data.nomor_surat}: ${data.judul}`);
  return c.json({ id, surat_tugas_text: suratText, message: "Penugasan berhasil diperbarui" });
});

app.delete("/assignments/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const role = canonicalRole(user);
  if (role !== "manager" && role !== "supervisor") {
    return c.json({ message: "Hanya Manager atau Supervisor yang dapat mengarsipkan penugasan" }, 403);
  }
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT nomor_surat, judul FROM audit_assignments WHERE id = ? AND deleted_at IS NULL")
    .bind(id).first<{ nomor_surat: string; judul: string }>();
  if (!existing) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);
  const used = await c.env.DB.prepare("SELECT COUNT(*) AS c FROM findings WHERE assignment_id = ? AND archived_at IS NULL").bind(id).first<{ c: number }>();
  if ((used?.c ?? 0) > 0) {
    return c.json({ message: "Penugasan masih memiliki temuan aktif. Selesaikan/arsipkan temuannya terlebih dahulu." }, 409);
  }
  // Soft-delete: program, checklist, tim, dan dokumen tetap tersimpan untuk retensi.
  const body = await c.req.json<any>().catch(() => ({}));
  const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  await c.env.DB.prepare("UPDATE audit_assignments SET deleted_at = ?, deleted_by = ?, deleted_reason = ?, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), user.id, reason || null, new Date().toISOString(), id).run();
  await writeLog(c.env.DB, user, "ASSIGNMENT_ARCHIVED", `Mengarsipkan penugasan ${existing.nomor_surat}: ${existing.judul}${reason ? ` — alasan: ${reason}` : ""}`);
  return c.json({ message: "Penugasan diarsipkan" });
});

// --- Program Audit & Checklist (dari template) ---
app.get("/assignments/:id/programs", async (c) => {
  const assignmentId = c.req.param("id");
  const assignment = await c.env.DB.prepare(
    `SELECT id FROM audit_assignments WHERE id = ? AND deleted_at IS NULL AND ${demoCreatorCondition("created_by", c.get("user"))}`
  ).bind(assignmentId).first();
  if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);
  const programs = await c.env.DB.prepare(
    `SELECT p.*, t.nama AS template_nama FROM audit_programs p
     LEFT JOIN audit_templates t ON t.id = p.template_id
     WHERE p.assignment_id = ? ORDER BY p.created_at ASC`
  ).bind(assignmentId).all<any>();
  const result = [];
  for (const program of programs.results ?? []) {
    const items = await c.env.DB.prepare(
      "SELECT * FROM audit_checklist_items WHERE program_id = ? ORDER BY sort_order ASC, created_at ASC"
    ).bind(program.id).all();
    result.push({ ...program, items: items.results ?? [] });
  }
  return c.json({ data: result });
});

app.post("/assignments/:id/programs", writeRoles, async (c) => {
  const user = c.get("user");
  const assignmentId = c.req.param("id");
  const assignment = await c.env.DB.prepare("SELECT id, judul FROM audit_assignments WHERE id = ?")
    .bind(assignmentId).first<{ id: string; judul: string }>();
  if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const templateId = optionalText(body.template_id, 80);
  let nama = cleanText(body.nama, 200);
  let lines: string[] = [];
  if (templateId) {
    const tpl = await c.env.DB.prepare("SELECT nama, konten FROM audit_templates WHERE id = ?")
      .bind(templateId).first<{ nama: string; konten: string }>();
    if (!tpl) return c.json({ message: "Template program tidak ditemukan" }, 400);
    if (!nama) nama = tpl.nama;
    lines = templateLinesToChecklist(tpl.konten);
  }
  if (!nama) nama = `Program Audit — ${assignment.judul}`;
  const now = new Date().toISOString();
  const programId = crypto.randomUUID();
  const statements = [
    c.env.DB.prepare("INSERT INTO audit_programs (id, assignment_id, template_id, nama, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(programId, assignmentId, templateId, nama, user.id, now),
    ...lines.map((text, idx) =>
      c.env.DB.prepare("INSERT INTO audit_checklist_items (id, program_id, item_text, is_done, sort_order, created_at) VALUES (?, ?, ?, 0, ?, ?)")
        .bind(crypto.randomUUID(), programId, text, idx * 10, now)
    ),
  ];
  await c.env.DB.batch(statements);
  await writeLog(c.env.DB, user, "PROGRAM_CREATE", `Membuat program audit "${nama}"${templateId ? " dari template" : ""} dengan ${lines.length} item checklist`);
  return c.json({ id: programId, items_created: lines.length }, 201);
});

app.put("/checklist-items/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const item = await c.env.DB.prepare("SELECT id, is_done FROM audit_checklist_items WHERE id = ?")
    .bind(id).first<{ id: string; is_done: number }>();
  if (!item) return c.json({ message: "Item checklist tidak ditemukan" }, 404);
  const done = body.is_done === true || body.is_done === 1;
  await c.env.DB.prepare(
    "UPDATE audit_checklist_items SET is_done = ?, done_by = ?, done_at = ? WHERE id = ?"
  ).bind(done ? 1 : 0, done ? user.id : null, done ? new Date().toISOString() : null, id).run();
  return c.json({ id, is_done: done ? 1 : 0, message: done ? "Item checklist ditandai selesai" : "Item checklist dibuka kembali" });
});

app.delete("/programs/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT nama FROM audit_programs WHERE id = ?")
    .bind(id).first<{ nama: string }>();
  if (!existing) return c.json({ message: "Program audit tidak ditemukan" }, 404);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM audit_checklist_items WHERE program_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM audit_programs WHERE id = ?").bind(id),
  ]);
  await writeLog(c.env.DB, user, "PROGRAM_DELETE", `Menghapus program audit: ${existing.nama}`);
  return c.json({ message: "Program audit berhasil dihapus" });
});

// --- Kolom kustom penugasan (override; supervisor/manager) ---
async function saveAssignmentCustomFields(c: Context<Env>) {
  const user = c.get("user");
  const role = canonicalRole(user);
  if (role !== "supervisor" && role !== "manager") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat mengatur kolom kustom penugasan" }, 403);
  }
  const assignmentId = c.req.param("id");
  const assignment = await c.env.DB.prepare("SELECT id, nomor_surat FROM audit_assignments WHERE id = ?").bind(assignmentId)
    .first<{ id: string; nomor_surat: string }>();
  if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const existingRows = await c.env.DB.prepare("SELECT field_key FROM assignment_custom_fields WHERE assignment_id = ?").bind(assignmentId).all<{ field_key: string }>();
  const existingKeys = new Set((existingRows.results ?? []).map((r) => r.field_key));

  let incoming;
  if (Array.isArray(body.fields)) {
    const normalized = normalizeFieldList(body.fields);
    if (normalized.errors.length) return c.json({ message: normalized.errors.join("; ") }, 400);
    incoming = normalized.fields;
  } else {
    const single = validateCustomField(body);
    if (!single.field || single.errors.length) return c.json({ message: single.errors.join("; ") || "Definisi kolom kustom tidak valid" }, 400);
    incoming = [single.field];
  }
  const mergedKeys = new Set([...existingKeys]);
  for (const field of incoming) mergedKeys.add(field.key);
  const replaceAll = Array.isArray(body.fields);
  const finalCount = replaceAll ? incoming.length : mergedKeys.size;
  if (finalCount > MAX_CUSTOM_FIELDS_PER_ASSIGNMENT) {
    return c.json({ message: `Maksimal ${MAX_CUSTOM_FIELDS_PER_ASSIGNMENT} kolom kustom per penugasan` }, 400);
  }

  const statements: D1PreparedStatement[] = [];
  if (replaceAll) {
    statements.push(c.env.DB.prepare("DELETE FROM assignment_custom_fields WHERE assignment_id = ?").bind(assignmentId));
  }
  incoming.forEach((field, index) => {
    statements.push(c.env.DB.prepare(
      `INSERT INTO assignment_custom_fields (id, assignment_id, field_key, label, data_type, unit, options_json, required, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(assignment_id, field_key) DO UPDATE SET
         label = excluded.label, data_type = excluded.data_type, unit = excluded.unit,
         options_json = excluded.options_json, required = excluded.required, sort_order = excluded.sort_order`
    ).bind(
      crypto.randomUUID(), assignmentId, field.key, field.label, field.type,
      field.unit ?? null, field.options ? JSON.stringify(field.options) : null,
      field.required ? 1 : 0, index * 10
    ));
  });
  await c.env.DB.batch(statements);
  await writeLog(c.env.DB, user, "ASSIGNMENT_CUSTOM_FIELDS_UPDATED",
    `Mengatur kolom kustom penugasan ${assignment.nomor_surat} (${incoming.length} kolom)`);
  const rows = await c.env.DB.prepare("SELECT * FROM assignment_custom_fields WHERE assignment_id = ? ORDER BY sort_order ASC, field_key ASC").bind(assignmentId).all();
  return c.json({ data: rows.results ?? [], message: "Kolom kustom penugasan disimpan" });
}

app.post("/assignments/:id/custom-fields", writeRoles, saveAssignmentCustomFields);
app.put("/assignments/:id/custom-fields", writeRoles, saveAssignmentCustomFields);

app.get("/assignments/:id/custom-fields", async (c) => {
  const assignmentId = c.req.param("id");
  const rows = await c.env.DB.prepare(
    `SELECT * FROM assignment_custom_fields WHERE assignment_id = ? ORDER BY sort_order ASC, field_key ASC`
  ).bind(assignmentId).all();
  return c.json({ data: rows.results ?? [] });
});

export default app;
