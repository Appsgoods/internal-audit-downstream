import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { getBrandingSettings } from "../lib/branding";
import {
  formatTanggalId,
  getReportTemplate,
  reportPayloadHashInput,
  riskLabel,
  sanitizeReportPayload,
  sanitizeReportTemplate,
  saveReportTemplate,
  type ReportPayload,
} from "../lib/report-format";
import { sha256Hex } from "../lib/signatures";
import { getSafeUploadExtension, isValidDate, validateUploadFileName, validateUploadSignature } from "../lib/validation";
import { createNotification } from "../lib/notifications";
import { canAccessCreatorWorld, demoColumnCondition, demoCreatorCondition, isDemoActor } from "../lib/demo-scope";
import { canonicalRole, isManager, isSupervisor, resolveActing } from "../lib/access-control";
import { getWorkflowRules } from "../lib/workflow-rules";
import { actionSignatureStatement } from "../lib/document-signatures";
import { dashboardStatsStatement } from "../lib/dashboard-stats";
import { A4_SECTION_KEY, createVersionSnapshot } from "../lib/report-versions";

const app = new Hono<Env>();

// Report resmi bersifat global: akun demo hanya membaca dunianya dan tidak
// boleh membuat/mengubah/memfinalisasi report.
app.use("*", async (c, next) => {
  const user = c.get("user");
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && isDemoActor(user)) {
    return c.json({ message: "Akun demo tidak dapat mengubah report audit" }, 403);
  }
  await next();
});

// --- Template Report (editable Admin) ---
app.get("/template", async (c) => {
  return c.json({ data: await getReportTemplate(c.env.DB) });
});

app.put("/template", async (c) => {
  const user = c.get("user");
  const role = canonicalRole(user);
  if (role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat menyusun format laporan" }, 403);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  const config = sanitizeReportTemplate(body);
  const previous = await getReportTemplate(c.env.DB);
  const now = new Date().toISOString();
  config.meta = {
    drafted_by: user.id,
    drafted_at: now,
    approved_by: null,
    approved_at: null,
    version: (previous.meta?.version ?? 1) + 1,
  };
  await saveReportTemplate(c.env.DB, config, user.id);
  await writeLog(c.env.DB, user, "REPORT_TEMPLATE_UPDATED",
    `Menyusun format laporan (draf v${config.meta.version})`);
  return c.json({ data: config, message: "Format laporan disimpan sebagai draf" });
});

app.post("/template/approve", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const acting = await resolveActing(c.env.DB, user, body.acting_as, body.delegation_id);
  if (!acting.ok) return c.json({ message: acting.message }, 400);
  if (canonicalRole(user) !== "manager" && acting.actingAs !== "manager") {
    return c.json({ message: "Hanya Manager (atau Supervisor acting berdelegasi) yang dapat menyetujui format laporan" }, 403);
  }
  const config = await getReportTemplate(c.env.DB);
  const rules = await getWorkflowRules(c.env.DB);
  if (rules.block_self_approval_if_edited && config.meta?.drafted_by === user.id) {
    return c.json({ message: "Self-approval ditolak: penyusun format tidak dapat menyetujuinya sendiri" }, 403);
  }
  const now = new Date().toISOString();
  config.meta = {
    ...(config.meta ?? { version: 1 }),
    approved_by: user.id,
    approved_at: now,
    version: config.meta?.version ?? 1,
  };
  await saveReportTemplate(c.env.DB, config, user.id);
  await actionSignatureStatement(c.env.DB, {
    entityType: "format_laporan", entityId: "default", slot: "approved", user,
    actingAs: acting.actingAs, delegationId: acting.delegation?.id ?? null,
    signatureRef: `format-laporan-approve:default:v${config.meta.version}:${now}`,
  }).run().catch(() => undefined);
  await writeLog(c.env.DB, user, "REPORT_TEMPLATE_APPROVED",
    `Menyetujui format laporan v${config.meta.version}${acting.actingAs ? ` sebagai ${acting.actingAs} (delegasi ${acting.delegation?.id})` : ""}`);
  return c.json({ data: config, message: "Format laporan disetujui" });
});

// --- Konteks penyusunan report dari satu penugasan ---
// Tim pemeriksa diambil dari audit assignment (team leader = auditor utama,
// anggota = tim tambahan, penanggung jawab = pembuat penugasan), sedangkan
// temuan dan action plan diambil dari temuan yang terikat penugasan.
app.get("/context/:assignmentId", async (c) => {
  // Konteks report memuat seluruh temuan penugasan + tim: khusus peran yang
  // memang berhak melihat laporan (bukan PIC/auditee).
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Format Laporan Audit hanya untuk Auditor, Admin, dan Manajemen" }, 403);
  const assignmentId = c.req.param("assignmentId");
  const assignment = await c.env.DB.prepare(
    `SELECT a.*, u.nama AS auditor_nama, u.email AS auditor_email, u.jabatan AS auditor_jabatan,
            cb.nama AS created_by_nama, cb.jabatan AS created_by_jabatan
     FROM audit_assignments a
     JOIN users u ON u.id = a.auditor_id
     LEFT JOIN users cb ON cb.id = a.created_by
     WHERE a.id = ? AND a.deleted_at IS NULL AND ${demoCreatorCondition("a.created_by", user)}`
  ).bind(assignmentId).first<any>();
  if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 404);

  const teamRows = await c.env.DB.prepare(
    `SELECT u.id, u.nama, u.email, u.jabatan, u.departemen, u.role
     FROM audit_assignment_auditors aa JOIN users u ON u.id = aa.user_id
     WHERE aa.assignment_id = ? ORDER BY aa.created_at ASC`
  ).bind(assignmentId).all<any>();
  const anggota = (teamRows.results ?? []).filter((u: any) => u.id !== assignment.auditor_id);

  const findingRows = await c.env.DB.prepare(
    `SELECT f.id, f.nomor, f.no_laporan, f.judul, f.deskripsi, f.kriteria, f.faktor_penyebab,
            f.indikasi_risiko, f.rekomendasi, f.action_plan, f.prioritas, f.risk_level, f.tipe_risiko,
            f.nama_pt, f.periode, f.management_response, f.created_at
     FROM findings f
     WHERE f.assignment_id = ? AND f.archived_at IS NULL AND ${demoColumnCondition("f.is_demo", user)}
     ORDER BY f.created_at ASC`
  ).bind(assignmentId).all<any>();
  const findings: any[] = [];
  for (const finding of findingRows.results ?? []) {
    const plans = await c.env.DB.prepare(
      `SELECT ap.id, ap.pic_id, ap.tindakan, ap.target_tanggal, ap.status, u.nama AS pic_nama,
              COALESCE(u.jabatan, u.departemen, '') AS pic_jabatan
       FROM action_plans ap JOIN users u ON u.id = ap.pic_id
       WHERE ap.finding_id = ? AND ap.archived_at IS NULL ORDER BY ap.created_at ASC`
    ).bind(finding.id).all<any>();
    findings.push({
      ...finding,
      indikasi_label: riskLabel(finding.prioritas, finding.risk_level),
      plans: plans.results ?? [],
    });
  }

  const branding = await getBrandingSettings(c.env.DB);
  const template = await getReportTemplate(c.env.DB);
  const penanggungJawab = assignment.created_by
    ? { nama: assignment.created_by_nama, jabatan: assignment.created_by_jabatan }
    : { nama: assignment.auditor_nama, jabatan: assignment.auditor_jabatan };
  const periodeText = assignment.tanggal_mulai || assignment.tanggal_selesai
    ? `${formatTanggalId(assignment.tanggal_mulai)} s.d. ${formatTanggalId(assignment.tanggal_selesai)}`
    : "-";

  return c.json({
    data: {
      template,
      branding: {
        company_name: branding.company_name,
        company_city: branding.company_city,
        app_name: branding.app_name,
        app_subtitle: branding.app_subtitle,
      },
      assignment: {
        id: assignment.id,
        nomor_surat: assignment.nomor_surat,
        judul: assignment.judul,
        area_audit: assignment.area_audit,
        tanggal_mulai: assignment.tanggal_mulai,
        tanggal_selesai: assignment.tanggal_selesai,
        created_at: assignment.created_at,
        status: assignment.status,
      },
      team: {
        penanggung_jawab: penanggungJawab,
        team_leader: { nama: assignment.auditor_nama, jabatan: assignment.auditor_jabatan },
        anggota: anggota.map((u: any) => ({ nama: u.nama, jabatan: u.jabatan, departemen: u.departemen })),
      },
      findings,
      defaults: {
        nomor_laporan: assignment.nomor_surat,
        audit_title: `${template.audit.audit_title_prefix} ${assignment.area_audit}`.trim(),
        periode: periodeText,
        tanggal_pemeriksaan: new Date().toISOString().slice(0, 10),
        dasar: [`Surat Tugas No. ${assignment.nomor_surat} tanggal ${formatTanggalId(assignment.created_at)}`],
        scope: template.audit.default_scope,
        tujuan: template.audit.default_tujuan,
        teknik: template.audit.default_teknik,
        latar:
          `Area ${assignment.area_audit} merupakan bagian yang diawasi melalui penugasan audit ${assignment.nomor_surat}. ` +
          `Pemeriksaan ini menilai pengendalian internal, kepatuhan, dan keandalan data pada area tersebut.`,
        overview:
          `Pemeriksaan dilakukan atas ${findings.length} temuan yang berasal dari penugasan ${assignment.nomor_surat}. ` +
          `Rincian temuan, faktor penyebab, indikasi risiko, rekomendasi, dan action plan diuraikan pada bagian berikut.`,
        sumber_data: "Dokumen dan data yang diserahkan oleh unit terkait serta hasil konfirmasi selama pemeriksaan.",
      },
    },
  });
});

// --- Foto evidence report (R2 privat) --------------------------------------
const REPORT_PHOTO_TYPES = ["image/png", "image/jpeg", "image/webp"];
const REPORT_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

app.post("/photos", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas foto wajib diisi" }, 400);
  if (!REPORT_PHOTO_TYPES.includes(file.type)) return c.json({ message: "Foto hanya PNG, JPG, atau WebP" }, 400);
  if (!file.size || file.size > REPORT_PHOTO_MAX_BYTES) return c.json({ message: "Ukuran foto maksimal 5MB" }, 400);
  const nameError = validateUploadFileName(file.name, file.type);
  if (nameError) return c.json({ message: nameError }, 400);
  const signatureError = await validateUploadSignature(file, file.type);
  if (signatureError) return c.json({ message: signatureError }, 400);
  const ext = getSafeUploadExtension(file.type, file.name);
  const key = `${crypto.randomUUID()}.${ext}`;
  await c.env.EVIDENCE_BUCKET.put(`report-photos/${key}`, file.stream(), { httpMetadata: { contentType: file.type } });
  await writeLog(c.env.DB, user, "REPORT_PHOTO_UPLOADED", `Mengunggah foto evidence report (${file.type}, ${file.size} byte)`);
  return c.json({ key, name: file.name.slice(0, 200) }, 201);
});

app.get("/photos/:name", async (c) => {
  const name = c.req.param("name") ?? "";
  if (!/^[0-9a-f-]{36}\.(png|jpe?g|webp)$/i.test(name)) return c.json({ message: "Nama foto tidak valid" }, 400);
  const object = await c.env.EVIDENCE_BUCKET.get(`report-photos/${name}`);
  if (!object) return c.json({ message: "Foto tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata?.contentType || "image/png",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

// --- Draft / Final Report --------------------------------------------------
// Draft disimpan sebagai snapshot JSON per bagian (header + daftar temuan +
// baris action plan). Saat final: dikunci dengan SHA-256 dan setiap baris
// Action Plan menjadi action plan nyata pada temuan (followup per PIC &
// due date). Revisi selalu versi baru; tautan followup lama dipertahankan.

type ReportRow = {
  id: string;
  assignment_id: string | null;
  parent_id: string | null;
  version: number;
  status: string;
  header_json: string;
  findings_json: string;
  document_hash: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
  creator_is_demo?: number | null;
  locked_by_review?: number;
  signers_locked?: number;
  signers_draft_json?: string | null;
  recipients_json?: string | null;
  distributed_at?: string | null;
  prepared_by?: string | null;
  reviewed_by?: string | null;
  approved_by?: string | null;
  approved_at?: string | null;
  lead_author_id?: string | null;
  author_id?: string | null;
};

function parseReportPayload(row: ReportRow): ReportPayload {
  try {
    return sanitizeReportPayload({
      header: JSON.parse(row.header_json),
      findings: JSON.parse(row.findings_json),
    });
  } catch {
    return sanitizeReportPayload({});
  }
}

async function loadReportRow(db: D1Database, id: string): Promise<ReportRow | null> {
  return db.prepare(
    `SELECT r.*, u.is_demo AS creator_is_demo FROM audit_reports r
     LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ? AND r.deleted_at IS NULL`
  ).bind(id).first<ReportRow>();
}

async function loadReportRowFor(
  db: D1Database,
  id: string,
  user: { role?: string; is_demo?: number }
): Promise<ReportRow | null> {
  const row = await loadReportRow(db, id);
  if (!row) return null;
  if (!canAccessCreatorWorld(user, row.creator_is_demo)) return null;
  return row;
}

function summarizeReport(row: ReportRow) {
  const payload = parseReportPayload(row);
  return {
    id: row.id,
    assignment_id: row.assignment_id,
    parent_id: row.parent_id,
    version: row.version,
    status: row.status,
    title: payload.header.audit_title || payload.header.nomor_laporan || "Report tanpa judul",
    nomor_laporan: payload.header.nomor_laporan,
    findings_count: payload.findings.length,
    document_hash: row.document_hash,
    created_at: row.created_at,
    updated_at: row.updated_at,
    locked_at: row.locked_at,
  };
}

app.get("/reports", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Format Laporan Audit hanya untuk Auditor, Admin, dan Manajemen" }, 403);
  const assignmentId = c.req.query("assignment_id") || "";
  const scope = demoCreatorCondition("created_by", user);
  const rows = assignmentId
    ? await c.env.DB.prepare(`SELECT * FROM audit_reports WHERE assignment_id = ? AND deleted_at IS NULL AND ${scope} ORDER BY created_at DESC LIMIT 100`).bind(assignmentId).all<ReportRow>()
    : await c.env.DB.prepare(`SELECT * FROM audit_reports WHERE deleted_at IS NULL AND ${scope} ORDER BY created_at DESC LIMIT 100`).all<ReportRow>();
  const items = rows.results ?? [];
  // Hitung TTD per laporan dalam satu query (bukan N+1).
  const sigMap = new Map<string, { total: number; signed: number }>();
  if (items.length) {
    const placeholders = items.map(() => "?").join(",");
    const sigRows = await c.env.DB.prepare(
      `SELECT entity_id, COUNT(*) AS total, SUM(CASE WHEN status = 'signed' THEN 1 ELSE 0 END) AS signed
       FROM document_signatures WHERE entity_type = 'laporan' AND entity_id IN (${placeholders})
       GROUP BY entity_id`
    ).bind(...items.map((item) => item.id)).all<{ entity_id: string; total: number; signed: number }>();
    for (const row of sigRows.results ?? []) sigMap.set(row.entity_id, { total: row.total, signed: row.signed ?? 0 });
  }
  return c.json({
    data: items.map((row) => ({
      ...summarizeReport(row),
      ttd_total: sigMap.get(row.id)?.total ?? 0,
      ttd_signed: sigMap.get(row.id)?.signed ?? 0,
    })),
  });
});

// Counter nomor laporan unik (satu nomor untuk satu laporan).
async function nextReportNumber(db: D1Database): Promise<string> {
  const year = new Date().getFullYear();
  const prefix = `IA-${year}`;
  const now = new Date().toISOString();
  await db.prepare("INSERT OR IGNORE INTO report_number_counters (prefix, last_number, updated_at) VALUES (?, 0, ?)")
    .bind(prefix, now).run();
  const row = await db.prepare("UPDATE report_number_counters SET last_number = last_number + 1, updated_at = ? WHERE prefix = ? RETURNING last_number")
    .bind(now, prefix).first<{ last_number: number }>();
  return `IA/${year}/${String(row?.last_number ?? 1).padStart(4, "0")}`;
}

app.post("/reports", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const assignmentId = body.assignment_id ? String(body.assignment_id) : null;
  if (assignmentId) {
    const exists = await c.env.DB.prepare("SELECT id FROM audit_assignments WHERE id = ?").bind(assignmentId).first();
    if (!exists) return c.json({ message: "Penugasan audit tidak ditemukan" }, 400);
  }
  const payload = sanitizeReportPayload(body);
  // Nomor laporan selalu dari counter unik bila belum diisi.
  if (!payload.header.nomor_laporan) payload.header.nomor_laporan = await nextReportNumber(c.env.DB);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO audit_reports (id, assignment_id, parent_id, version, status, header_json, findings_json, document_hash, created_by, created_at, updated_at, locked_at)
     VALUES (?, ?, NULL, 1, 'draft', ?, ?, NULL, ?, ?, ?, NULL)`
  ).bind(id, assignmentId, JSON.stringify(payload.header), JSON.stringify(payload.findings), user.id, now, now).run();
  await writeLog(c.env.DB, user, "REPORT_DRAFT_CREATED", `Membuat draft report ${payload.header.nomor_laporan || "(tanpa nomor)"} dengan ${payload.findings.length} temuan`);
  return c.json({ id, message: "Draft report dibuat" }, 201);
});

app.get("/reports/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  const followups = await c.env.DB.prepare(
    `SELECT fo.id, fo.report_finding_key, fo.finding_id, fo.action_plan_id,
            f.judul AS finding_judul, ap.tindakan, ap.target_tanggal, u.nama AS pic_nama
     FROM audit_report_followups fo
     JOIN findings f ON f.id = fo.finding_id
     JOIN action_plans ap ON ap.id = fo.action_plan_id
     JOIN users u ON u.id = ap.pic_id
     WHERE fo.report_id = ? ORDER BY fo.created_at ASC`
  ).bind(row.id).all();
  let recipients: unknown = null;
  try { recipients = row.recipients_json ? JSON.parse(row.recipients_json) : null; } catch { recipients = null; }
  return c.json({ data: {
    ...summarizeReport(row),
    header: parseReportPayload(row).header,
    findings: parseReportPayload(row).findings,
    followups: followups.results ?? [],
    recipients,
    distributed_at: row.distributed_at ?? null,
    prepared_by: row.prepared_by ?? null,
    reviewed_by: row.reviewed_by ?? null,
    approved_by: row.approved_by ?? null,
    approved_at: row.approved_at ?? null,
  } });
});

app.put("/reports/:id", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status !== "draft") return c.json({ message: "Report final terkunci. Buat revisi versi baru untuk mengubah." }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const expectedUpdatedAt = typeof body.expected_updated_at === "string" ? body.expected_updated_at : "";
  if (expectedUpdatedAt && expectedUpdatedAt !== row.updated_at) {
    return c.json({ message: "Laporan sudah diubah pengguna lain. Muat ulang sebelum menyimpan.", current_updated_at: row.updated_at }, 409);
  }
  const payload = sanitizeReportPayload(body);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE audit_reports SET header_json = ?, findings_json = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(payload.header), JSON.stringify(payload.findings), now, row.id).run();
  await writeLog(c.env.DB, user, "REPORT_DRAFT_UPDATED", `Menyimpan draft report ${payload.header.nomor_laporan || row.id} (${payload.findings.length} temuan)`);
  return c.json({ message: "Draft report disimpan", updated_at: now });
});

app.delete("/reports/:id", allow("Admin"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status !== "draft") return c.json({ message: "Report final tidak dapat dihapus" }, 409);
  const used = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM audit_report_followups WHERE report_id = ?").bind(row.id).first<{ n: number }>();
  if ((used?.n ?? 0) > 0) return c.json({ message: "Report sudah memiliki followup dan tidak dapat dihapus" }, 409);
  // Bersihkan foto evidence milik draft ini yang tidak dipakai versi report lain.
  const payload = parseReportPayload(row);
  const photoKeys = [...new Set(payload.findings.flatMap((finding) => finding.foto))];
  for (const key of photoKeys) {
    const stillUsed = await c.env.DB.prepare(
      "SELECT id FROM audit_reports WHERE id != ? AND findings_json LIKE ? LIMIT 1"
    ).bind(row.id, `%${key}%`).first();
    if (!stillUsed) {
      await c.env.EVIDENCE_BUCKET.delete(`report-photos/${key}`).catch((error) =>
        console.error("Report photo delete failed (cleanup manual bila perlu):", key, error)
      );
    }
  }
  const versionRows = await c.env.DB.prepare("SELECT content_key FROM report_versions WHERE report_id = ?").bind(row.id)
    .all<{ content_key: string }>();
  for (const version of versionRows.results ?? []) {
    await c.env.EVIDENCE_BUCKET.delete(version.content_key).catch(() => undefined);
  }
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM report_versions WHERE report_id = ?").bind(row.id),
    c.env.DB.prepare("DELETE FROM audit_reports WHERE id = ?").bind(row.id),
  ]);
  await writeLog(c.env.DB, user, "REPORT_DRAFT_DELETED", `Menghapus draft report ${row.id}`);
  return c.json({ message: "Draft report dihapus" });
});

async function reportFinalizeErrors(db: D1Database, row: ReportRow): Promise<string[]> {
  const errors: string[] = [];
  if (!["approved", "final"].includes(row.status)) {
    errors.push("Laporan harus disetujui Manager terlebih dahulu (status approved)");
  }
  const sections = await db.prepare("SELECT section_key, status FROM report_sections WHERE report_id = ?")
    .bind(row.id).all<{ section_key: string; status: string }>();
  const sectionMap = new Map((sections.results ?? []).map((section) => [section.section_key, section.status]));
  for (const key of ["overview", "conclusion"]) {
    if (sectionMap.get(key) !== "approved") errors.push(`Section ${key} belum disetujui Supervisor`);
  }
  for (const section of sections.results ?? []) {
    if (section.status !== "approved") errors.push(`Section ${section.section_key} belum approved (${section.status})`);
  }
  const sigs = await db.prepare(
    "SELECT slot, status FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ?"
  ).bind(row.id, row.version).all<{ slot: string | null; status: string }>();
  const signerRows = sigs.results ?? [];
  if (!signerRows.length) errors.push("Belum ada penandatangan/TTD yang ditetapkan");
  if (signerRows.some((sig) => sig.status === "pending")) errors.push("Masih ada tanda tangan yang menunggu");
  if (signerRows.some((sig) => sig.status === "rejected")) errors.push("Ada tanda tangan yang ditolak");
  const requiredSlots = await db.prepare(
    "SELECT slot, min_signers FROM report_format_signature_slots WHERE report_format_id = 'default' AND document_type = 'laporan' AND min_signers > 0"
  ).all<{ slot: string; min_signers: number }>();
  for (const config of requiredSlots.results ?? []) {
    const signed = signerRows.filter((sig) => (sig.slot ?? "prepared") === config.slot && sig.status === "signed").length;
    if (signed < config.min_signers) errors.push(`Slot ${config.slot} butuh minimal ${config.min_signers} TTD (baru ${signed})`);
  }
  return [...new Set(errors)];
}

app.post("/reports/:id/finalize", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status === "final") return c.json({ message: "Report sudah final" }, 409);
  const readinessErrors = await reportFinalizeErrors(c.env.DB, row);
  if (readinessErrors.length) return c.json({ message: readinessErrors.join("; ") }, 409);
  // Draft temuan yang sudah dipreview wajib punya risiko & PIC sebelum final.
  const draftIssues = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM report_finding_drafts WHERE report_id = ? AND (risk_level IS NULL OR risk_level = '' OR pic_user_id IS NULL)"
  ).bind(row.id).first<{ n: number }>();
  if ((draftIssues?.n ?? 0) > 0) {
    return c.json({ message: "Masih ada draft temuan tanpa risiko atau PIC. Lengkapi di panel Temuan sebelum finalisasi." }, 409);
  }
  const payload = parseReportPayload(row);
  if (!payload.findings.length) return c.json({ message: "Tambahkan minimal satu temuan sebelum finalisasi" }, 400);

  // Validasi menyeluruh SEBELUM menulis apa pun.
  const errors: string[] = [];
  for (const [index, finding] of payload.findings.entries()) {
    if (!finding.judul.trim()) errors.push(`Temuan #${index + 1}: judul wajib diisi`);
    if (!finding.kondisi.trim()) errors.push(`Temuan #${index + 1}: kondisi wajib diisi`);
    for (const [planIndex, plan] of finding.action_plans.entries()) {
      if (!plan.text.trim()) errors.push(`Temuan #${index + 1} action plan #${planIndex + 1}: uraian wajib diisi`);
      if (!plan.pic_id) errors.push(`Temuan #${index + 1} action plan #${planIndex + 1}: PIC wajib dipilih`);
      if (!isValidDate(plan.due_date)) errors.push(`Temuan #${index + 1} action plan #${planIndex + 1}: due date tidak valid`);
    }
  }
  const picIds = [...new Set(payload.findings.flatMap((f) => f.action_plans.map((p) => p.pic_id)).filter((id): id is string => Boolean(id)))];
  const reportDemo = row.creator_is_demo === 1 ? 1 : 0;
  for (const picId of picIds) {
    const pic = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_demo = ?")
      .bind(picId, reportDemo).first();
    if (!pic) errors.push("Salah satu PIC pada action plan tidak ditemukan/tidak aktif (atau bukan akun PIC)");
  }
  if (errors.length) return c.json({ message: errors.slice(0, 12).join("; ") }, 400);

  const assignment = row.assignment_id
    ? await c.env.DB.prepare("SELECT area_audit FROM audit_assignments WHERE id = ?").bind(row.assignment_id).first<{ area_audit: string }>()
    : null;
  const now = new Date().toISOString();
  let createdFindings = 0;
  let createdPlans = 0;
  const statements: D1PreparedStatement[] = [];
  const pendingNotifications: Array<Parameters<typeof createNotification>[1]> = [];

  for (const finding of payload.findings) {
    let findingId = finding.finding_id;
    if (findingId) {
      const exists = await c.env.DB.prepare("SELECT id FROM findings WHERE id = ? AND archived_at IS NULL").bind(findingId).first();
      if (!exists) findingId = null;
    }
    if (!findingId) {
      findingId = crypto.randomUUID();
      const nomor = `IA-${now.slice(0, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const prioritas = finding.indikasi === "Tinggi" ? "Tinggi" : finding.indikasi === "Rendah" ? "Rendah" : "Sedang";
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO findings (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, kriteria, faktor_penyebab,
             indikasi_risiko, rekomendasi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at, updated_at, assignment_id, is_demo, source_report_id, source_finding_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Operasional', 0, 'Open', ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          findingId, nomor, payload.header.nomor_laporan || null, payload.header.periode || null,
          assignment?.area_audit || payload.header.audit_title || null, finding.judul, finding.kondisi,
          finding.kriteria || null, finding.faktor.join("; ") || null, finding.indikasi_risiko.join("; ") || null,
          finding.rekomendasi.join("; ") || null, finding.action_plans[0]?.text || "Tindak lanjut sesuai action plan",
          prioritas, user.id, now, now, row.assignment_id, reportDemo, row.id, finding.id
        ),
        c.env.DB.prepare(
          `INSERT INTO finding_activities (id, finding_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
           VALUES (?, ?, ?, ?, 'FINDING_CREATE', ?, 'Open', ?)`
        ).bind(crypto.randomUUID(), findingId, user.id, user.role, `Temuan dibuat dari finalisasi report: ${finding.judul}`, now),
        // Hubungkan draft temuan hasil preview ke finding yang dibuat.
        c.env.DB.prepare(
          `UPDATE report_finding_drafts SET finding_id = ?, updated_at = ?
           WHERE report_id = ? AND finding_id IS NULL AND lower(trim(title)) = lower(trim(?))`
        ).bind(findingId, now, row.id, finding.judul)
      );
      finding.finding_id = findingId;
      createdFindings++;
    }
    for (const plan of finding.action_plans) {
      if (plan.created_action_plan_id || !plan.pic_id) continue;
      const planId = crypto.randomUUID();
      statements.push(
        c.env.DB.prepare(
          `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at, updated_at)
           VALUES (?, ?, ?, 'Korektif', ?, ?, 'Belum Jalan', ?, ?)`
        ).bind(planId, findingId, plan.text, plan.pic_id, plan.due_date, now, now),
        c.env.DB.prepare(
          `INSERT INTO audit_report_followups (id, report_id, report_finding_key, finding_id, action_plan_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), row.id, finding.id, findingId, planId, now)
      );
      plan.created_action_plan_id = planId;
      createdPlans++;
      pendingNotifications.push({
        userId: plan.pic_id,
        findingId,
        actionPlanId: planId,
        type: "ASSIGNMENT",
        title: "Action plan dari report final",
        message: `${plan.text} (due ${formatTanggalId(plan.due_date)})`,
      });
    }
  }

  const documentHash = await sha256Hex(reportPayloadHashInput(payload));
  statements.push(
    c.env.DB.prepare(
      "UPDATE audit_reports SET findings_json = ?, status = 'final', document_hash = ?, locked_at = ?, updated_at = ? WHERE id = ?"
    ).bind(JSON.stringify(payload.findings), documentHash, now, now, row.id),
    dashboardStatsStatement(c.env.DB, reportDemo)
  );
  // Snapshot versi otomatis sebelum final (bila editor A4 dipakai).
  const a4Section = await c.env.DB.prepare(
    "SELECT id FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(row.id, A4_SECTION_KEY).first();
  if (a4Section) {
    await createVersionSnapshot(c.env.DB, c.env.EVIDENCE_BUCKET, row, user, "Sebelum final", "Snapshot otomatis sebelum finalisasi");
  }
  // Satu transaksi D1: findings, followup, status final, dan stats commit bersama.
  await c.env.DB.batch(statements);
  for (const notif of pendingNotifications) {
    await createNotification(c.env.DB, notif);
  }
  await writeLog(c.env.DB, user, "REPORT_FINALIZED",
    `Finalisasi report ${payload.header.nomor_laporan || row.id}: ${payload.findings.length} temuan, ${createdFindings} temuan baru, ${createdPlans} action plan followup. Hash ${documentHash.slice(0, 16)}…`);
  return c.json({
    message: `Report final dikunci. ${createdFindings} temuan baru dan ${createdPlans} action plan followup dibuat.`,
    document_hash: documentHash,
    created_findings: createdFindings,
    created_action_plans: createdPlans,
  });
});

app.get("/reports/:id/finalize-readiness", async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  const errors = await reportFinalizeErrors(c.env.DB, row);
  return c.json({ data: { ready: errors.length === 0, errors } });
});

app.post("/reports/:id/revise", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (!["final", "approved", "distributed", "archived"].includes(row.status)) {
    return c.json({ message: "Revisi hanya untuk report yang sudah disetujui/final" }, 409);
  }
  const payload = parseReportPayload(row);
  const newId = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO audit_reports (id, assignment_id, parent_id, version, status, header_json, findings_json, document_hash, created_by, created_at, updated_at, locked_at)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, NULL, ?, ?, ?, NULL)`
  ).bind(newId, row.assignment_id, row.id, row.version + 1, JSON.stringify(payload.header), JSON.stringify(payload.findings), user.id, now, now).run();
  await writeLog(c.env.DB, user, "REPORT_REVISED", `Membuat revisi versi ${row.version + 1} dari report ${row.id}`);
  return c.json({ id: newId, message: `Revisi versi ${row.version + 1} dibuat sebagai draft baru` }, 201);
});

// Alur status LHA: draft → in_review → approved → distributed → archived
// (status lama 'final' diperlakukan sebagai approved).
const REPORT_FLOW_STATUSES = ["draft", "in_review", "approved", "distributed", "archived"] as const;

app.post("/reports/:id/status", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const next = String(body.status || "");
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  if (!(REPORT_FLOW_STATUSES as readonly string[]).includes(next)) {
    return c.json({ message: "Status laporan tidak valid" }, 400);
  }
  const current = row.status === "final" ? "approved" : row.status;
  const allowed: Record<string, string[]> = {
    draft: ["in_review"],
    in_review: ["approved", "draft"],
    approved: ["distributed", "archived"],
    distributed: ["archived"],
    archived: [],
  };
  if (!allowed[current]?.includes(next)) {
    return c.json({ message: `Transisi status ${current} → ${next} tidak diizinkan` }, 409);
  }
  const acting = await resolveActing(c.env.DB, user, body.acting_as, body.delegation_id);
  if (!acting.ok) return c.json({ message: acting.message }, 400);
  if ((next === "approved" || next === "archived") && canonicalRole(user) !== "manager" && acting.actingAs !== "manager") {
    return c.json({ message: "Hanya Manager (atau Supervisor acting berdelegasi) yang dapat menyetujui/mengarsipkan laporan" }, 403);
  }
  if (next === "approved") {
    if (row.locked_by_review === 1) {
      return c.json({ message: "Selesaikan sesi review terlebih dahulu sebelum menyetujui laporan" }, 409);
    }
    const sections = await c.env.DB.prepare("SELECT section_key, status FROM report_sections WHERE report_id = ?")
      .bind(row.id).all<{ section_key: string; status: string }>();
    const sectionMap = new Map((sections.results ?? []).map((section) => [section.section_key, section.status]));
    for (const key of ["overview", "conclusion"]) {
      if (sectionMap.get(key) !== "approved") return c.json({ message: `Section ${key} belum disetujui Supervisor` }, 409);
    }
    const notApproved = (sections.results ?? []).filter((section) => section.status !== "approved");
    if (notApproved.length) {
      return c.json({ message: `Masih ada section belum approved: ${notApproved.map((section) => section.section_key).join(", ")}` }, 409);
    }
    if (row.created_by === user.id || row.lead_author_id === user.id || row.prepared_by === user.id) {
      return c.json({ message: "Self-approval ditolak: Anda pembuat/penyusun laporan ini" }, 403);
    }
    const rules = await getWorkflowRules(c.env.DB);
    if (rules.block_self_approval_if_edited && row.reviewed_by === user.id) {
      return c.json({ message: "Self-approval ditolak: Anda pengedit terakhir laporan ini" }, 403);
    }
  }

  const now = new Date().toISOString();
  const updates = ["status = ?", "updated_at = ?"];
  const values: unknown[] = [next, now];
  if (next === "in_review") {
    updates.push("prepared_by = COALESCE(prepared_by, ?)", "prepared_at = COALESCE(prepared_at, ?)");
    values.push(user.id, now);
  } else if (next === "draft") {
    updates.push("reviewed_by = ?", "reviewed_at = ?");
    values.push(user.id, now);
  } else if (next === "approved") {
    updates.push("approved_by = ?", "approved_at = ?", "acting_as = ?", "delegation_id = ?", "locked_at = COALESCE(locked_at, ?)");
    values.push(user.id, now, acting.actingAs, acting.delegation?.id ?? null, now);
  } else if (next === "distributed") {
    const recipients = (Array.isArray(body.recipients) ? body.recipients : []).slice(0, 50).map((item: any) => ({
      nama: String(item?.nama ?? item ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200),
      metode: item?.metode ? String(item.metode).slice(0, 80) : "email",
      tanggal: item?.tanggal ? String(item.tanggal).slice(0, 40) : now,
    })).filter((item: { nama: string }) => item.nama);
    if (!recipients.length) return c.json({ message: "Daftar penerima distribusi wajib diisi" }, 400);
    updates.push("recipients_json = ?", "distributed_at = ?");
    values.push(JSON.stringify(recipients), now);
  } else if (next === "archived") {
    updates.push("locked_at = COALESCE(locked_at, ?)");
    values.push(now);
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(`UPDATE audit_reports SET ${updates.join(", ")} WHERE id = ?`).bind(...values, row.id),
  ];
  if (next === "approved") {
    // Bila signer sudah punya baris pending pada slot approved, tandatangani
    // baris itu (jangan membuat duplikat signer_key yang sama).
    const signerKey = `u:${user.id}`;
    const existingSig = await c.env.DB.prepare(
      "SELECT id, status FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? AND slot = 'approved' AND signer_key = ?"
    ).bind(row.id, row.version, signerKey).first<{ id: string; status: string }>();
    if (existingSig && existingSig.status === "pending") {
      statements.push(c.env.DB.prepare(
        `UPDATE document_signatures SET status = 'signed', signature_method = 'digital', signed_at = ?,
           acting_as = ?, delegation_id = ?, note = ? WHERE id = ? AND status = 'pending'`
      ).bind(now, acting.actingAs, acting.delegation?.id ?? null, note || null, existingSig.id));
    } else if (!existingSig) {
      statements.push(actionSignatureStatement(c.env.DB, {
        entityType: "laporan", entityId: row.id, version: row.version, slot: "approved", user,
        actingAs: acting.actingAs, delegationId: acting.delegation?.id ?? null, note,
        signatureRef: `laporan-approve:${row.id}:v${row.version}:${now}`,
      }));
    }
  }
  await c.env.DB.batch(statements);
  await writeLog(c.env.DB, user, `REPORT_STATUS_${next.toUpperCase()}`,
    `Status laporan ${row.id} → ${next}${acting.actingAs ? ` sebagai ${acting.actingAs} (delegasi ${acting.delegation?.id})` : ""}${note ? ` — ${note}` : ""}`);
  return c.json({ message: `Status laporan menjadi ${next}`, status: next });
});

export default app;
