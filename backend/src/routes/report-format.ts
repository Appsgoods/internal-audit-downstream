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
import { dashboardStatsStatement } from "../lib/dashboard-stats";

const app = new Hono<Env>();

// Report resmi bersifat global: akun demo hanya membaca dunianya dan tidak
// boleh membuat/mengubah/memfinalisasi report.
app.use("*", async (c, next) => {
  if (isDemoActor(c.get("user")) && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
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
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat mengubah template report" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const config = sanitizeReportTemplate(body);
  await saveReportTemplate(c.env.DB, config, user.id);
  await writeLog(c.env.DB, user, "REPORT_TEMPLATE_UPDATED", "Super Admin mengubah template format report");
  return c.json({ data: config, message: "Template report berhasil disimpan" });
});

// --- Konteks penyusunan report dari satu penugasan ---
// Tim pemeriksa diambil dari audit assignment (team leader = auditor utama,
// anggota = tim tambahan, penanggung jawab = pembuat penugasan), sedangkan
// temuan dan action plan diambil dari temuan yang terikat penugasan.
app.get("/context/:assignmentId", async (c) => {
  // Konteks report memuat seluruh temuan penugasan + tim: khusus peran yang
  // memang berhak melihat laporan (bukan PIC/auditee).
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Report Audit hanya untuk Auditor, Admin, dan Manajemen" }, 403);
  const assignmentId = c.req.param("assignmentId");
  const assignment = await c.env.DB.prepare(
    `SELECT a.*, u.nama AS auditor_nama, u.email AS auditor_email, u.jabatan AS auditor_jabatan,
            cb.nama AS created_by_nama, cb.jabatan AS created_by_jabatan
     FROM audit_assignments a
     JOIN users u ON u.id = a.auditor_id
     LEFT JOIN users cb ON cb.id = a.created_by
     WHERE a.id = ? AND ${demoCreatorCondition("a.created_by", user)}`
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
     LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ?`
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
  if (user.role === "PIC") return c.json({ message: "Report Audit hanya untuk Auditor, Admin, dan Manajemen" }, 403);
  const assignmentId = c.req.query("assignment_id") || "";
  const scope = demoCreatorCondition("created_by", user);
  const rows = assignmentId
    ? await c.env.DB.prepare(`SELECT * FROM audit_reports WHERE assignment_id = ? AND ${scope} ORDER BY created_at DESC LIMIT 100`).bind(assignmentId).all<ReportRow>()
    : await c.env.DB.prepare(`SELECT * FROM audit_reports WHERE ${scope} ORDER BY created_at DESC LIMIT 100`).all<ReportRow>();
  return c.json({ data: (rows.results ?? []).map(summarizeReport) });
});

app.post("/reports", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const assignmentId = body.assignment_id ? String(body.assignment_id) : null;
  if (assignmentId) {
    const exists = await c.env.DB.prepare("SELECT id FROM audit_assignments WHERE id = ?").bind(assignmentId).first();
    if (!exists) return c.json({ message: "Penugasan audit tidak ditemukan" }, 400);
  }
  const payload = sanitizeReportPayload(body);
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
  return c.json({ data: { ...summarizeReport(row), header: parseReportPayload(row).header, findings: parseReportPayload(row).findings, followups: followups.results ?? [] } });
});

app.put("/reports/:id", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status !== "draft") return c.json({ message: "Report final terkunci. Buat revisi versi baru untuk mengubah." }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const payload = sanitizeReportPayload(body);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE audit_reports SET header_json = ?, findings_json = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(payload.header), JSON.stringify(payload.findings), now, row.id).run();
  await writeLog(c.env.DB, user, "REPORT_DRAFT_UPDATED", `Menyimpan draft report ${payload.header.nomor_laporan || row.id} (${payload.findings.length} temuan)`);
  return c.json({ message: "Draft report disimpan" });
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
  await c.env.DB.prepare("DELETE FROM audit_reports WHERE id = ?").bind(row.id).run();
  await writeLog(c.env.DB, user, "REPORT_DRAFT_DELETED", `Menghapus draft report ${row.id}`);
  return c.json({ message: "Draft report dihapus" });
});

app.post("/reports/:id/finalize", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status !== "draft") return c.json({ message: "Report sudah final" }, 409);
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
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO findings (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, kriteria, faktor_penyebab,
             indikasi_risiko, rekomendasi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at, updated_at, assignment_id, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Operasional', 0, 'Open', ?, ?, ?, ?, ?)`
        ).bind(
          findingId, nomor, payload.header.nomor_laporan || null, payload.header.periode || null,
          assignment?.area_audit || payload.header.audit_title || null, finding.judul, finding.kondisi,
          finding.kriteria || null, finding.faktor.join("; ") || null, finding.indikasi_risiko.join("; ") || null,
          finding.rekomendasi.join("; ") || null, finding.action_plans[0]?.text || "Tindak lanjut sesuai action plan",
          prioritas, user.id, now, now, row.assignment_id, reportDemo
        ),
        c.env.DB.prepare(
          `INSERT INTO finding_activities (id, finding_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
           VALUES (?, ?, ?, ?, 'FINDING_CREATE', ?, 'Open', ?)`
        ).bind(crypto.randomUUID(), findingId, user.id, user.role, `Temuan dibuat dari finalisasi report: ${finding.judul}`, now),
      ]);
      finding.finding_id = findingId;
      createdFindings++;
    }
    for (const plan of finding.action_plans) {
      if (plan.created_action_plan_id || !plan.pic_id) continue;
      const planId = crypto.randomUUID();
      await c.env.DB.batch([
        c.env.DB.prepare(
          `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at, updated_at)
           VALUES (?, ?, ?, 'Korektif', ?, ?, 'Belum Jalan', ?, ?)`
        ).bind(planId, findingId, plan.text, plan.pic_id, plan.due_date, now, now),
        c.env.DB.prepare(
          `INSERT INTO audit_report_followups (id, report_id, report_finding_key, finding_id, action_plan_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(crypto.randomUUID(), row.id, finding.id, findingId, planId, now),
      ]);
      plan.created_action_plan_id = planId;
      createdPlans++;
      await createNotification(c.env.DB, {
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
  await c.env.DB.prepare(
    "UPDATE audit_reports SET findings_json = ?, status = 'final', document_hash = ?, locked_at = ?, updated_at = ? WHERE id = ?"
  ).bind(JSON.stringify(payload.findings), documentHash, now, now, row.id).run();
  await dashboardStatsStatement(c.env.DB, reportDemo).run();
  await writeLog(c.env.DB, user, "REPORT_FINALIZED",
    `Finalisasi report ${payload.header.nomor_laporan || row.id}: ${payload.findings.length} temuan, ${createdFindings} temuan baru, ${createdPlans} action plan followup. Hash ${documentHash.slice(0, 16)}…`);
  return c.json({
    message: `Report final dikunci. ${createdFindings} temuan baru dan ${createdPlans} action plan followup dibuat.`,
    document_hash: documentHash,
    created_findings: createdFindings,
    created_action_plans: createdPlans,
  });
});

app.post("/reports/:id/revise", allow("Admin", "Auditor"), async (c) => {
  const user = c.get("user");
  const row = await loadReportRowFor(c.env.DB, c.req.param("id") ?? "", user);
  if (!row) return c.json({ message: "Report tidak ditemukan" }, 404);
  if (row.status !== "final") return c.json({ message: "Revisi hanya untuk report final" }, 409);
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

export default app;
