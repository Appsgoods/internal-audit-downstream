import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { canAccessCreatorWorld } from "../lib/demo-scope";
import { canonicalRole } from "../lib/access-control";
import { sanitizeReportPayload, buildTipTapDocFromPayload } from "../lib/report-format";
import { MAX_UPLOAD_BYTES, sanitizeFileName } from "../lib/validation";

const app = new Hono<Env>();

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function bytesContain(haystack: Uint8Array, needle: string): boolean {
  const target = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= haystack.length - target.length; i++) {
    for (let j = 0; j < target.length; j++) if (haystack[i + j] !== target[j]) continue outer;
    return true;
  }
  return false;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function canUseReports(user: Env["Variables"]["user"]): boolean {
  const role = canonicalRole(user);
  return role === "staff_auditor" || role === "supervisor" || role === "manager" || role === "admin";
}

async function loadReportAccess(db: D1Database, user: Env["Variables"]["user"], reportId: string) {
  const row = await db.prepare(
    `SELECT r.id, r.created_by, u.is_demo AS creator_is_demo FROM audit_reports r
     LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ? AND r.deleted_at IS NULL`
  ).bind(reportId).first<{ id: string; created_by: string | null; creator_is_demo: number | null }>();
  if (!row) return null;
  if (!canAccessCreatorWorld(user, row.creator_is_demo)) return null;
  if (!canUseReports(user)) return null;
  return row;
}

// Upload laporan Word yang sudah jadi → draft laporan + file asli di R2.
app.post("/drafts", async (c) => {
  const user = c.get("user");
  if (!canUseReports(user)) return c.json({ message: "Hanya Staff, Supervisor, atau Manager yang dapat mengunggah laporan" }, 403);
  if (canonicalRole(user) === "auditee_pic") return c.json({ message: "PIC tidak dapat mengunggah laporan" }, 403);

  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "File .docx wajib diunggah" }, 400);
  if (!/\.docx$/i.test(file.name)) return c.json({ message: "Hanya file .docx yang didukung" }, 400);
  if (file.size <= 0) return c.json({ message: "File kosong" }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return c.json({ message: `Ukuran file maksimal ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB` }, 413);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return c.json({ message: "File bukan .docx yang valid (signature ZIP tidak cocok)" }, 400);
  if (!bytesContain(bytes, "word/document.xml")) return c.json({ message: "Struktur dokumen Word tidak ditemukan di dalam file" }, 400);

  let payloadRaw: unknown;
  try {
    payloadRaw = JSON.parse(String(form.payload ?? "{}"));
  } catch {
    return c.json({ message: "Payload hasil parse tidak valid" }, 400);
  }
  const payload = sanitizeReportPayload(payloadRaw);
  if (!payload.findings.length) return c.json({ message: "Laporan tidak memiliki temuan yang bisa disimpan" }, 400);
  const assignmentId = form.assignment_id ? String(form.assignment_id) : null;
  if (assignmentId) {
    const assignment = await c.env.DB.prepare("SELECT id FROM audit_assignments WHERE id = ? AND deleted_at IS NULL").bind(assignmentId).first();
    if (!assignment) return c.json({ message: "Penugasan audit tidak ditemukan" }, 400);
  }
  const warningsRaw = Array.isArray((payloadRaw as { warnings?: unknown }).warnings) ? (payloadRaw as { warnings: unknown[] }).warnings : [];
  const warnings = warningsRaw.filter((w): w is string => typeof w === "string").map((w) => w.slice(0, 500)).slice(0, 200);
  const parserVersion = typeof (payloadRaw as { parser_version?: unknown }).parser_version === "string"
    ? String((payloadRaw as { parser_version: string }).parser_version).slice(0, 40)
    : null;

  const hash = await sha256Hex(bytes);
  const duplicateFile = await c.env.DB.prepare(
    `SELECT f.report_id FROM report_source_files f
     JOIN audit_reports r ON r.id = f.report_id
     WHERE f.sha256 = ? AND f.deleted_at IS NULL AND r.deleted_at IS NULL LIMIT 1`
  ).bind(hash).first<{ report_id: string }>();
  if (duplicateFile) {
    return c.json({ message: "File Word yang sama sudah pernah diunggah.", duplicate_report_id: duplicateFile.report_id }, 409);
  }
  if (payload.header.nomor_laporan) {
    const duplicateNumber = await c.env.DB.prepare(
      `SELECT id FROM audit_reports WHERE deleted_at IS NULL AND json_extract(header_json, '$.nomor_laporan') = ? LIMIT 1`
    ).bind(payload.header.nomor_laporan).first<{ id: string }>();
    if (duplicateNumber) {
      return c.json({ message: `Nomor laporan ${payload.header.nomor_laporan} sudah dipakai laporan lain.`, duplicate_report_id: duplicateNumber.id }, 409);
    }
  }

  const picIds = [...new Set(payload.findings.flatMap((f) => f.action_plans.map((p) => p.pic_id).filter(Boolean) as string[]))];
  const picNames = new Map<string, string>();
  if (picIds.length) {
    const ph = picIds.map(() => "?").join(",");
    const picRows = await c.env.DB.prepare(`SELECT id, nama FROM users WHERE id IN (${ph})`).bind(...picIds).all<{ id: string; nama: string }>();
    for (const r of picRows.results ?? []) picNames.set(r.id, r.nama);
  }
  const docJson = JSON.stringify(buildTipTapDocFromPayload(payload, picNames));
  const reportId = crypto.randomUUID();
  const fileId = crypto.randomUUID();
  const now = new Date().toISOString();
  const r2Key = `report-sources/${reportId}/${crypto.randomUUID()}.docx`;
  await c.env.EVIDENCE_BUCKET.put(r2Key, bytes, { httpMetadata: { contentType: DOCX_MIME } });
  const safeName = sanitizeFileName(file.name).slice(0, 200) || "laporan.docx";
  try {
    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO audit_reports
          (id, assignment_id, parent_id, version, status, header_json, findings_json, document_hash,
           created_by, created_at, updated_at, locked_at, lead_author_id, authors_json, content_version,
           classification, source, parser_version, parse_warnings_json, source_file_id)
         VALUES (?, ?, NULL, 1, 'draft', ?, ?, NULL, ?, ?, ?, NULL, ?, ?, 1, 'RAHASIA', 'upload_docx', ?, ?, ?)`
      ).bind(
        reportId, assignmentId, JSON.stringify(payload.header), JSON.stringify(payload.findings),
        user.id, now, now, user.id,
        JSON.stringify([{ user_id: user.id, role: "author", section_keys: [] }]),
        parserVersion, warnings.length ? JSON.stringify(warnings) : null, fileId
      ),
      c.env.DB.prepare(
        `INSERT INTO report_source_files (id, report_id, file_name, content_type, size_bytes, sha256, r2_key, uploaded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(fileId, reportId, safeName, DOCX_MIME, file.size, hash, r2Key, user.id, now),
      c.env.DB.prepare(
        `INSERT INTO report_sections (id, report_id, section_key, section_type, owner_user_id, content_json, status, version, updated_by, updated_at)
         VALUES (?, ?, ?, 'editor', ?, ?, 'draft', 1, ?, ?)`
      ).bind(crypto.randomUUID(), reportId, "a4_content", "editor", user.id, docJson, user.id, now),
      ...payload.findings.map((f, i) => {
        const firstPlan = f.action_plans[0];
        return c.env.DB.prepare(
          `INSERT INTO report_finding_drafts
            (id, report_id, finding_key, finding_id, sort_order, title, cause, impact, risk_level, kategori, amount, recommendation, management_response, action_plan, pic_user_id, pic_name, target_date, created_by, created_at, updated_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(), reportId, `fk-${i + 1}`, i, f.judul,
          f.faktor.join("\n") || null, f.indikasi_risiko.join("\n") || null,
          ["Tinggi", "Menengah", "Rendah"].includes(f.indikasi) ? f.indikasi : null,
          f.kategori || null, f.rekomendasi.join("\n") || null, f.konfirmasi_isi || null,
          f.action_plans.map((p) => p.text).filter(Boolean).join("\n") || null,
          firstPlan?.pic_id || null, firstPlan?.pic_id ? (picNames.get(firstPlan.pic_id) ?? null) : null,
          firstPlan?.due_date || null, user.id, now, now
        );
      }),
    ]);
  } catch (error) {
    await c.env.EVIDENCE_BUCKET.delete(r2Key).catch(() => undefined);
    throw error;
  }
  await writeLog(c.env.DB, user, "REPORT_DOCX_UPLOADED",
    `Mengunggah laporan Word ${safeName} (${payload.findings.length} temuan, ${warnings.length} warning) sebagai draft ${reportId}`);
  return c.json({ id: reportId, warnings, message: "Laporan Word tersimpan sebagai draft" }, 201);
});

app.get("/:reportId/source/meta", async (c) => {
  const user = c.get("user");
  const reportId = c.req.param("reportId") ?? "";
  if (!(await loadReportAccess(c.env.DB, user, reportId))) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const row = await c.env.DB.prepare(
    `SELECT f.id, f.file_name, f.size_bytes, f.sha256, f.created_at, u.nama AS uploaded_by_nama
     FROM report_source_files f LEFT JOIN users u ON u.id = f.uploaded_by
     WHERE f.report_id = ? AND f.deleted_at IS NULL ORDER BY f.created_at DESC LIMIT 1`
  ).bind(reportId).first();
  if (!row) return c.json({ message: "Laporan ini tidak memiliki sumber file Word" }, 404);
  return c.json({ data: row });
});

app.get("/:reportId/source", async (c) => {
  const user = c.get("user");
  const reportId = c.req.param("reportId") ?? "";
  if (!(await loadReportAccess(c.env.DB, user, reportId))) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const row = await c.env.DB.prepare(
    `SELECT file_name, content_type, r2_key FROM report_source_files
     WHERE report_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1`
  ).bind(reportId).first<{ file_name: string; content_type: string | null; r2_key: string }>();
  if (!row) return c.json({ message: "Laporan ini tidak memiliki sumber file Word" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(row.r2_key);
  if (!object) return c.json({ message: "File asli tidak ditemukan di storage" }, 404);
  const safeName = sanitizeFileName(row.file_name) || "laporan.docx";
  await writeLog(c.env.DB, user, "REPORT_DOCX_DOWNLOADED", `Mengunduh file Word asli laporan ${reportId} (${safeName})`);
  return new Response(object.body, {
    headers: {
      "Content-Type": row.content_type || DOCX_MIME,
      "Content-Disposition": `attachment; filename="${safeName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export default app;
