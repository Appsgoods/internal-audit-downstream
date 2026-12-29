import { Hono, type Context } from "hono";
import type { Env } from "../middleware/auth";
import { demoFlag, isDemoActor } from "../lib/demo-scope";
import { auditContentBlock, canonicalRole as canonicalOf, resolveActing, isManager, isSupervisor } from "../lib/access-control";
import { writeLog } from "../lib/audit";
import { isValidDate } from "../lib/validation";
import { createNotification } from "../lib/notifications";
import { A4_SECTION_KEY, createVersionSnapshot } from "../lib/report-versions";
import { detectFindingDrafts } from "../lib/report-finding-detect";
import { canAccessCreatorWorld } from "../lib/demo-scope";
import {
  isSignatureMethod,
  isSignatureSlot,
  signatureStatement,
  slotRank,
  type SignatureSlot,
} from "../lib/document-signatures";
import {
  buildKCPReportFormat,
  extractAssignment,
  parseFindings,
  generateReportNo,
} from "../lib/kcp-report-format";

const app = new Hono<Env>();

type ReportRow = {
  id: string;
  status: string;
  version: number;
  content_version: number;
  locked_by_review: number;
  signers_locked: number;
  signers_draft_json?: string | null;
  created_by: string | null;
  lead_author_id: string | null;
  reviewer_id: string | null;
  findings_json: string;
  assignment_id: string | null;
  creator_is_demo?: number | null;
  collab_id?: string;
};

const SECTION_KEY_RE = /^[a-z0-9_-]{1,64}$/;
const SECTION_STATUSES = ["draft", "ready_for_review", "in_review", "needs_revision", "approved"] as const;
const LOCK_TTL_MS = 5 * 60 * 1000;

app.use("*", async (c, next) => {
  const user = c.get("user");
  const mutating = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if (mutating && isDemoActor(user)) {
    return c.json({ message: "Akun demo tidak dapat mengubah laporan" }, 403);
  }
  await next();
});

function requireAuditContent(c: Context<Env>): { user: Env["Variables"]["user"]; role: ReturnType<typeof canonicalOf> } | Response {
  const user = c.get("user");
  const block = auditContentBlock(user);
  if (block) return c.json({ message: block }, 403);
  return { user, role: canonicalOf(user) };
}

async function loadReport(db: D1Database, user: Env["Variables"]["user"], reportId: string): Promise<ReportRow | null> {
  const row = await db.prepare(
    `SELECT r.*, u.is_demo AS creator_is_demo
     FROM audit_reports r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.id = ? AND r.deleted_at IS NULL`
  ).bind(reportId).first<ReportRow>();
  if (!row) return null;
  if (!canAccessCreatorWorld(user, row.creator_is_demo)) return null;
  return row;
}

async function writeCollabLog(
  db: D1Database,
  user: { id: string; nama?: string; role?: string },
  action: string,
  details: string,
  reportId: string,
  opts: { sectionKey?: string | null; version?: number | null; actingAs?: string | null; delegationId?: string | null } = {}
) {
  await db.prepare(
    `INSERT INTO audit_logs
      (id, user_id, user_nama, user_role, action, details, finding_id, entity_type, entity_id, section_key, entity_version, acting_as, delegation_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'laporan', ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(), user.id, user.nama ?? user.id, user.role ?? "Pengguna",
    action, details.slice(0, 2000), reportId, opts.sectionKey ?? null,
    opts.version ?? null, opts.actingAs ?? null, opts.delegationId ?? null, new Date().toISOString()
  ).run();
}

// ---------------------------------------------------------------------------
// Penandatangan laporan (semua akun audit; Admin Sistem/PIC ditolak)
// ---------------------------------------------------------------------------

type SlotConfig = {
  slot: string;
  label: string;
  min_signers: number;
  max_signers: number;
  allowed_roles_json: string;
};

async function loadSlotConfigs(db: D1Database): Promise<Map<string, SlotConfig>> {
  const rows = await db.prepare(
    "SELECT * FROM report_format_signature_slots WHERE report_format_id = 'default' AND document_type = 'laporan' ORDER BY sort_order ASC"
  ).all<SlotConfig>();
  const map = new Map<string, SlotConfig>();
  for (const row of rows.results ?? []) map.set(row.slot, row);
  if (!map.size) {
    map.set("prepared", { slot: "prepared", label: "Prepared by", min_signers: 1, max_signers: 5, allowed_roles_json: '["staff_auditor","supervisor","manager"]' });
    map.set("reviewed", { slot: "reviewed", label: "Reviewed by", min_signers: 1, max_signers: 2, allowed_roles_json: '["supervisor"]' });
    map.set("approved", { slot: "approved", label: "Approved by", min_signers: 1, max_signers: 1, allowed_roles_json: '["manager"]' });
    map.set("received", { slot: "received", label: "Received by", min_signers: 0, max_signers: 3, allowed_roles_json: '["auditee_pic","external"]' });
  }
  return map;
}

function parseAllowedRoles(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

app.get("/:id/signers", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT ds.* FROM document_signatures ds
     WHERE ds.entity_type = 'laporan' AND ds.entity_id = ?
     ORDER BY ds.document_version DESC, ds.sign_order ASC, ds.created_at ASC LIMIT 200`
  ).bind(report.id).all();
  let draft: unknown[] = [];
  try { draft = report.signers_draft_json ? JSON.parse(report.signers_draft_json) : []; } catch { draft = []; }
  return c.json({ data: rows.results ?? [], draft, locked: report.signers_locked === 1 });
});

// Kandidat signer per laporan: anggota tim penugasan + pembuat/lead + Manager/PIC aktif.
app.get("/:id/eligible-signers", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const ids = new Set<string>();
  if (report.assignment_id) {
    const assignment = await c.env.DB.prepare(
      "SELECT auditor_id, created_by FROM audit_assignments WHERE id = ? AND deleted_at IS NULL"
    ).bind(report.assignment_id).first<{ auditor_id: string | null; created_by: string | null }>();
    if (assignment?.auditor_id) ids.add(assignment.auditor_id);
    if (assignment?.created_by) ids.add(assignment.created_by);
    const members = await c.env.DB.prepare(
      "SELECT user_id FROM audit_assignment_auditors WHERE assignment_id = ?"
    ).bind(report.assignment_id).all<{ user_id: string }>();
    for (const member of members.results ?? []) ids.add(member.user_id);
  }
  if (report.created_by) ids.add(report.created_by);
  if (report.lead_author_id) ids.add(report.lead_author_id);
  const extras = await c.env.DB.prepare(
    "SELECT id FROM users WHERE is_active = 1 AND is_demo = ? AND canonical_role IN ('manager','auditee_pic')"
  ).bind(demoFlag(user)).all<{ id: string }>();
  for (const extra of extras.results ?? []) ids.add(extra.id);
  if (!ids.size) return c.json({ data: [] });
  const list = [...ids];
  const placeholders = list.map(() => "?").join(",");
  const rows = await c.env.DB.prepare(
    `SELECT id, nama, jabatan, role, job_level, canonical_role FROM users
     WHERE is_active = 1 AND is_demo = ? AND id IN (${placeholders}) ORDER BY nama ASC LIMIT 100`
  ).bind(demoFlag(user), ...list).all();
  return c.json({ data: rows.results ?? [] });
});

// Simpan pilihan signer sebagai DRAFT (belum membuat baris pending/TTD).
app.put("/:id/signers/draft", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Draft signer hanya saat laporan draft" }, 409);
  if (report.signers_locked === 1) return c.json({ message: "Daftar penandatangan sudah dikunci" }, 409);
  const signedRows = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? AND status = 'signed'"
  ).bind(report.id, report.version).first<{ n: number }>();
  if ((signedRows?.n ?? 0) > 0) return c.json({ message: "Sudah ada tanda tangan; pilihan tidak dapat diubah" }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const raw = Array.isArray(body.signers) ? body.signers : [];
  if (raw.length > 20) return c.json({ message: "Maksimal 20 penandatangan" }, 400);
  const clean: Array<Record<string, unknown>> = [];
  for (const item of raw) {
    const slot = String(item?.slot || "");
    if (!isSignatureSlot(slot)) return c.json({ message: `Slot tidak valid: ${slot || "(kosong)"}` }, 400);
    if (item?.user_id) {
      const signer = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?")
        .bind(String(item.user_id), demoFlag(user)).first();
      if (!signer) return c.json({ message: "Signer tidak ditemukan atau tidak aktif" }, 400);
      clean.push({ slot, user_id: String(item.user_id) });
    } else {
      const name = String(item?.signer_name || "").trim().slice(0, 200);
      const method = String(item?.signature_method || "otp_email");
      if (!name) return c.json({ message: "Nama signer eksternal wajib diisi" }, 400);
      if (method !== "upload_basah" && method !== "otp_email") return c.json({ message: "Metode signer eksternal tidak valid" }, 400);
      clean.push({ slot, signer_name: name, signature_method: method });
    }
  }
  await c.env.DB.prepare("UPDATE audit_reports SET signers_draft_json = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(clean), new Date().toISOString(), report.id).run();
  await writeCollabLog(c.env.DB, user, "SIGNERS_DRAFT_SAVED", `Menyimpan draft ${clean.length} penandatangan LHA`, report.id, { version: report.version });
  return c.json({ data: clean, message: "Pilihan tersimpan (belum ditetapkan)" });
});

app.put("/:id/signers", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Penandatangan hanya dapat diubah saat laporan draft" }, 409);
  if (report.signers_locked === 1) return c.json({ message: "Daftar penandatangan sudah dikunci. Buat revisi versi baru untuk mengubah." }, 409);

  const signedRows = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? AND status = 'signed'"
  ).bind(report.id, report.version).first<{ n: number }>();
  if ((signedRows?.n ?? 0) > 0) return c.json({ message: "Sudah ada tanda tangan tercatat; penandatangan tidak dapat diubah" }, 409);

  const body = await c.req.json<any>().catch(() => ({}));
  type Incoming = { slot: string; user_id?: string; signer_name?: string; signer_role?: string; signature_method?: string };
  let incoming: Incoming[] = [];
  if (Array.isArray(body.signers)) incoming = body.signers;
  else if (body.slots && typeof body.slots === "object") {
    for (const [slot, list] of Object.entries(body.slots as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string") incoming.push({ slot, user_id: item });
        else if (item && typeof item === "object") incoming.push({ ...(item as Incoming), slot });
      }
    }
  }
  if (!incoming.length) return c.json({ message: "Isi penandatangan per slot" }, 400);
  if (incoming.length > 20) return c.json({ message: "Maksimal 20 penandatangan" }, 400);

  const configs = await loadSlotConfigs(c.env.DB);
  const preparedIds = new Set<string>();
  const approvedIds: string[] = [];
  const seenUsers = new Set<string>();
  const counts = new Map<string, number>();
  type Resolved = { slot: string; userId: string | null; name: string; roleLabel: string; method: string; canonical: string };
  const resolved: Resolved[] = [];

  for (const item of incoming) {
    const slot = String(item.slot || "");
    if (!isSignatureSlot(slot)) return c.json({ message: `Slot tidak valid: ${slot || "(kosong)"}` }, 400);
    const config = configs.get(slot);
    if (!config) return c.json({ message: `Slot ${slot} tidak dikonfigurasi untuk laporan` }, 400);
    const allowed = parseAllowedRoles(config.allowed_roles_json);
    const method = String(item.signature_method || (item.user_id ? "digital" : "otp_email"));
    if (!isSignatureMethod(method)) return c.json({ message: "Metode TTD tidak valid" }, 400);

    if (item.user_id) {
      const userId = String(item.user_id);
      if (seenUsers.has(userId)) return c.json({ message: "Pengguna yang sama tidak boleh berada di dua slot" }, 400);
      seenUsers.add(userId);
      const signer = await c.env.DB.prepare(
        "SELECT id, nama, role, job_level, canonical_role FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?"
      ).bind(userId, demoFlag(user)).first<any>();
      if (!signer) return c.json({ message: "Salah satu penandatangan tidak ditemukan atau tidak aktif" }, 400);
      const canon = canonicalOf(signer);
      if (!allowed.includes(canon)) {
        return c.json({ message: `Peran ${canon} tidak diizinkan untuk slot ${config.label}` }, 400);
      }
      if (slot === "prepared") preparedIds.add(userId);
      if (slot === "approved") approvedIds.push(userId);
      resolved.push({ slot, userId, name: signer.nama, roleLabel: config.label, method, canonical: canon });
    } else {
      if (!allowed.includes("external")) return c.json({ message: `Penandatangan eksternal hanya untuk slot penerimaan` }, 400);
      const name = String(item.signer_name || "").trim().slice(0, 200);
      if (!name) return c.json({ message: "Nama penandatangan eksternal wajib diisi" }, 400);
      if (method === "digital") return c.json({ message: "TTD eksternal memakai upload_basah atau otp_email" }, 400);
      resolved.push({ slot, userId: null, name, roleLabel: config.label, method, canonical: "external" });
    }
    counts.set(slot, (counts.get(slot) ?? 0) + 1);
  }

  for (const [slot, config] of configs) {
    const count = counts.get(slot) ?? 0;
    if (count < config.min_signers || count > config.max_signers) {
      return c.json({ message: `Slot ${config.label} membutuhkan ${config.min_signers}–${config.max_signers} signer (diisi ${count})` }, 400);
    }
  }

  // Self-approval: approver bukan pembuat, lead author, penyusun, atau pengedit section terakhir.
  const lastEditors = await c.env.DB.prepare(
    "SELECT DISTINCT updated_by FROM report_sections WHERE report_id = ? AND updated_by IS NOT NULL"
  ).bind(report.id).all<{ updated_by: string }>();
  const editorIds = new Set((lastEditors.results ?? []).map((r) => r.updated_by));
  for (const approvedId of approvedIds) {
    if (approvedId === report.created_by || approvedId === report.lead_author_id || preparedIds.has(approvedId) || editorIds.has(approvedId)) {
      return c.json({ message: "Self-approval ditolak: approver tidak boleh menjadi pembuat/penyusun/pengedit terakhir laporan" }, 403);
    }
  }

  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "DELETE FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? AND status = 'pending'"
    ).bind(report.id, report.version),
  ];
  for (const item of resolved) {
    statements.push(signatureStatement(c.env.DB, {
      entityType: "laporan",
      entityId: report.id,
      documentVersion: report.version,
      signOrder: slotRank("laporan", item.slot),
      slot: item.slot as SignatureSlot,
      signerUserId: item.userId,
      signerName: item.name,
      signerRole: item.roleLabel,
      signerType: item.userId ? "internal" : "external",
      signatureMethod: item.method as never,
    }));
  }
  await c.env.DB.batch(statements);
  await writeCollabLog(c.env.DB, user, "SIGNERS_SELECTED",
    `Menetapkan ${resolved.length} penandatangan LHA versi ${report.version}`, report.id, { version: report.version });
  const rows = await c.env.DB.prepare(
    "SELECT * FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? ORDER BY sign_order ASC, created_at ASC"
  ).bind(report.id, report.version).all();
  return c.json({ data: rows.results ?? [], message: "Penandatangan laporan ditetapkan" });
});

app.post("/:id/signers/lock", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan sudah final; penandatangan terkunci" }, 409);
  const pendingCount = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? AND status = 'pending'"
  ).bind(report.id, report.version).first<{ n: number }>();
  if ((pendingCount?.n ?? 0) === 0) return c.json({ message: "Tetapkan penandatangan terlebih dahulu (belum ada baris pending)" }, 400);
  await c.env.DB.prepare("UPDATE audit_reports SET signers_locked = 1, signers_draft_json = NULL, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), report.id).run();
  await writeCollabLog(c.env.DB, gate.user, "SIGNERS_LOCKED", "Mengunci daftar penandatangan laporan", report.id, { version: report.version });
  return c.json({ message: "Daftar penandatangan dikunci" });
});

// ---------------------------------------------------------------------------
// Komentar laporan (Langkah 4): anchor teks, thread, resolve, mention.
// ---------------------------------------------------------------------------
async function loadComment(db: D1Database, reportId: string, commentId: string) {
  return db.prepare("SELECT * FROM report_comments WHERE id = ? AND report_id = ?")
    .bind(commentId, reportId).first<any>();
}

app.get("/:id/comments", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT rc.*, u.nama AS author_nama, u.role AS author_role, u.job_level AS author_job_level,
            u.canonical_role AS author_canonical, ru.nama AS resolved_by_nama,
            (SELECT COUNT(*) FROM report_comment_likes l WHERE l.comment_id = rc.id) AS like_count,
            EXISTS(SELECT 1 FROM report_comment_likes l WHERE l.comment_id = rc.id AND l.user_id = ?) AS liked_by_me
     FROM report_comments rc
     LEFT JOIN users u ON u.id = rc.author_id
     LEFT JOIN users ru ON ru.id = rc.resolved_by
     WHERE rc.report_id = ? AND rc.deleted_at IS NULL ORDER BY rc.created_at ASC LIMIT 500`
  ).bind(report.id, gate.user.id).all();
  return c.json({ data: rows.results ?? [] });
});

app.post("/:id/comments", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
  if (!text) return c.json({ message: "Isi komentar wajib diisi" }, 400);
  const anchorId = typeof body.anchor_id === "string" ? body.anchor_id.trim().slice(0, 100) : null;
  const quotedText = typeof body.quoted_text === "string" ? body.quoted_text.trim().slice(0, 500) : null;
  let parentId: string | null = null;
  if (body.parent_id) {
    const parent = await loadComment(c.env.DB, report.id, String(body.parent_id));
    if (!parent) return c.json({ message: "Komentar induk tidak ditemukan" }, 400);
    parentId = parent.id;
  }
  const mentionsRaw: unknown[] = Array.isArray(body.mentions) ? body.mentions : [];
  const mentionIds: string[] = [];
  for (const raw of mentionsRaw.slice(0, 10)) {
    const id = String(raw ?? "");
    if (!id || mentionIds.includes(id)) continue;
    const target = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?")
      .bind(id, demoFlag(user)).first();
    if (target) mentionIds.push(id);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO report_comments (id, report_id, parent_id, author_id, body, anchor_id, quoted_text, mentions_json, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  ).bind(id, report.id, parentId, user.id, text, anchorId, quotedText, mentionIds.length ? JSON.stringify(mentionIds) : null, now, now).run();
  for (const mentionId of mentionIds) {
    if (mentionId === user.id) continue;
    await createNotification(c.env.DB, {
      userId: mentionId,
      type: "COMMENT",
      title: "Anda disebut dalam komentar laporan",
      message: `${user.nama}: ${text.slice(0, 140)}`,
      link: `/laporan/${report.id}?tab=catatan`,
    });
  }
  await writeCollabLog(c.env.DB, user, "REPORT_COMMENT_CREATED",
    `Komentar${parentId ? " balasan" : ""} pada laporan${anchorId ? ` (anchor ${anchorId})` : ""}: ${text.slice(0, 160)}`,
    report.id, { version: report.content_version });
  const row = await c.env.DB.prepare(
    `SELECT rc.*, u.nama AS author_nama, u.role AS author_role, u.job_level AS author_job_level, u.canonical_role AS author_canonical
     FROM report_comments rc LEFT JOIN users u ON u.id = rc.author_id WHERE rc.id = ?`
  ).bind(id).first();
  return c.json({ data: row, message: "Komentar dibuat" }, 201);
});

async function setCommentStatus(c: any, resolved: boolean) {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const comment = await loadComment(c.env.DB, report.id, c.req.param("commentId") ?? "");
  if (!comment) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  const privileged = role === "supervisor" || role === "manager";
  if (!privileged && comment.author_id !== user.id) {
    return c.json({ message: "Hanya penulis, Supervisor, atau Manager yang dapat mengubah status komentar" }, 403);
  }
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE report_comments SET status = ?, resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ?")
    .bind(resolved ? "resolved" : "open", resolved ? user.id : null, resolved ? now : null, now, comment.id).run();
  await writeCollabLog(c.env.DB, user, resolved ? "REPORT_COMMENT_RESOLVED" : "REPORT_COMMENT_REOPENED",
    `${resolved ? "Menyelesaikan" : "Membuka kembali"} komentar ${comment.id}`, report.id, { version: report.content_version });
  return c.json({ message: resolved ? "Komentar diselesaikan" : "Komentar dibuka kembali" });
}

app.post("/:id/comments/:commentId/resolve", (c) => setCommentStatus(c, true));
app.post("/:id/comments/:commentId/reopen", (c) => setCommentStatus(c, false));

app.post("/:id/comments/:commentId/like", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const comment = await loadComment(c.env.DB, report.id, c.req.param("commentId") ?? "");
  if (!comment || comment.deleted_at) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  const existing = await c.env.DB.prepare("SELECT 1 AS one FROM report_comment_likes WHERE comment_id = ? AND user_id = ?")
    .bind(comment.id, user.id).first();
  let liked: boolean;
  if (existing) {
    await c.env.DB.prepare("DELETE FROM report_comment_likes WHERE comment_id = ? AND user_id = ?").bind(comment.id, user.id).run();
    liked = false;
  } else {
    await c.env.DB.prepare("INSERT INTO report_comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)")
      .bind(comment.id, user.id, new Date().toISOString()).run();
    liked = true;
  }
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM report_comment_likes WHERE comment_id = ?").bind(comment.id).first<{ n: number }>();
  return c.json({ data: { liked, like_count: row?.n ?? 0 } });
});

app.patch("/:id/comments/:commentId", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const comment = await loadComment(c.env.DB, report.id, c.req.param("commentId") ?? "");
  if (!comment || comment.deleted_at) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  if (comment.author_id !== user.id) return c.json({ message: "Hanya penulis yang dapat mengedit komentar" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const text = typeof body.body === "string" ? body.body.trim().slice(0, 5000) : "";
  if (!text) return c.json({ message: "Isi komentar wajib diisi" }, 400);
  await c.env.DB.prepare("UPDATE report_comments SET body = ?, updated_at = ? WHERE id = ?")
    .bind(text, new Date().toISOString(), comment.id).run();
  await writeCollabLog(c.env.DB, user, "REPORT_COMMENT_EDITED", `Mengedit komentar ${comment.id}`, report.id, { version: report.content_version });
  return c.json({ message: "Komentar diperbarui" });
});

app.delete("/:id/comments/:commentId", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const comment = await loadComment(c.env.DB, report.id, c.req.param("commentId") ?? "");
  if (!comment || comment.deleted_at) return c.json({ message: "Komentar tidak ditemukan" }, 404);
  if (comment.author_id !== user.id && role !== "supervisor" && role !== "manager") {
    return c.json({ message: "Hanya penulis, Supervisor, atau Manager yang dapat menghapus komentar" }, 403);
  }
  await c.env.DB.prepare("UPDATE report_comments SET deleted_at = ?, deleted_by = ?, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), user.id, new Date().toISOString(), comment.id).run();
  await writeCollabLog(c.env.DB, user, "REPORT_COMMENT_DELETED", `Menghapus komentar ${comment.id}`, report.id, { version: report.content_version });
  return c.json({ message: "Komentar dihapus" });
});

// ---------------------------------------------------------------------------
// Draft temuan terstruktur (Langkah 3): preview sebelum finalisasi.
// ---------------------------------------------------------------------------
type FindingDraftInput = {
  finding_key?: unknown; title?: unknown; cause?: unknown; impact?: unknown; risk_level?: unknown;
  amount?: unknown; recommendation?: unknown; management_response?: unknown; action_plan?: unknown;
  pic_user_id?: unknown; pic_name?: unknown; target_date?: unknown; sort_order?: unknown; kategori?: unknown;
};

const DRAFT_RISK_LEVELS = ["", "Tinggi", "Menengah", "Rendah"];

async function loadDrafts(db: D1Database, reportId: string) {
  const rows = await db.prepare(
    `SELECT d.*, u.nama AS pic_user_nama FROM report_finding_drafts d
     LEFT JOIN users u ON u.id = d.pic_user_id
     WHERE d.report_id = ? ORDER BY d.sort_order ASC, d.created_at ASC`
  ).bind(reportId).all();
  return rows.results ?? [];
}

app.get("/:id/finding-drafts", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  return c.json({ data: await loadDrafts(c.env.DB, report.id) });
});

app.post("/:id/finding-drafts/detect", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  if (body.content_json === undefined) return c.json({ message: "content_json wajib dikirim" }, 400);
  const detected = detectFindingDrafts(body.content_json);
  const existing = new Set((await loadDrafts(c.env.DB, report.id)).map((d: any) => d.finding_key));
  return c.json({
    data: detected.map((draft) => ({ ...draft, already_exists: existing.has(String(draft.finding_key)) })),
    warnings: detected.length ? [] : ["Tidak ada temuan yang terdeteksi. Pastikan heading temuan diikuti label Faktor Penyebab / Indikasi Risiko."],
  });
});

app.put("/:id/finding-drafts", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan terkunci" }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const raw = Array.isArray(body.drafts) ? body.drafts as FindingDraftInput[] : [];
  if (raw.length > 200) return c.json({ message: "Maksimal 200 draft temuan" }, 400);
  const existingRows = await loadDrafts(c.env.DB, report.id);
  const existingByKey = new Map(existingRows.map((row: any) => [row.finding_key, row]));
  const seen = new Set<string>();
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  const keys: string[] = [];
  for (const [index, item] of raw.entries()) {
    const key = String(item.finding_key ?? "").trim().slice(0, 100);
    if (!key || seen.has(key)) return c.json({ message: `finding_key kosong/duplikat pada baris ${index + 1}` }, 400);
    seen.add(key); keys.push(key);
    const title = String(item.title ?? "").trim().slice(0, 300);
    if (!title) return c.json({ message: `Judul temuan baris ${index + 1} wajib diisi` }, 400);
    const risk = String(item.risk_level ?? "");
    if (!DRAFT_RISK_LEVELS.includes(risk)) return c.json({ message: `Risiko baris ${index + 1} tidak valid` }, 400);
    const targetDate = String(item.target_date ?? "").trim().slice(0, 20);
    if (targetDate && !isValidDate(targetDate)) return c.json({ message: `Target tanggal baris ${index + 1} tidak valid` }, 400);
    const picId = item.pic_user_id ? String(item.pic_user_id) : null;
    if (picId) {
      const pic = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?")
        .bind(picId, demoFlag(user)).first();
      if (!pic) return c.json({ message: `PIC baris ${index + 1} tidak ditemukan/tidak aktif` }, 400);
    }
    const existing = existingByKey.get(key) as any;
    const amount = Number(item.amount ?? 0);
    statements.push(c.env.DB.prepare(
      `INSERT INTO report_finding_drafts
        (id, report_id, finding_key, finding_id, sort_order, title, cause, impact, risk_level, kategori, amount,
         recommendation, management_response, action_plan, pic_user_id, pic_name, target_date, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(report_id, finding_key) DO UPDATE SET
         sort_order = excluded.sort_order, title = excluded.title, cause = excluded.cause, impact = excluded.impact,
         risk_level = excluded.risk_level, kategori = excluded.kategori, amount = excluded.amount, recommendation = excluded.recommendation,
         management_response = excluded.management_response, action_plan = excluded.action_plan,
         pic_user_id = excluded.pic_user_id, pic_name = excluded.pic_name, target_date = excluded.target_date,
         updated_at = excluded.updated_at`
    ).bind(
      existing?.id ?? crypto.randomUUID(), report.id, key, existing?.finding_id ?? null, index,
      title, String(item.cause ?? "").slice(0, 10000) || null, String(item.impact ?? "").slice(0, 10000) || null,
      risk || null, String(item.kategori ?? "").trim().slice(0, 120) || null, Number.isFinite(amount) ? amount : 0,
      String(item.recommendation ?? "").slice(0, 10000) || null, String(item.management_response ?? "").slice(0, 10000) || null,
      String(item.action_plan ?? "").slice(0, 10000) || null, picId,
      String(item.pic_name ?? "").slice(0, 200) || null, targetDate || null, user.id, now, now
    ));
  }
  // Hapus draft yang tidak lagi dikirim (kecuali yang sudah terhubung finding).
  const keep = new Set(keys);
  for (const row of existingRows as any[]) {
    if (!keep.has(row.finding_key) && !row.finding_id) {
      statements.push(c.env.DB.prepare("DELETE FROM report_finding_drafts WHERE id = ?").bind(row.id));
    }
  }
  if (statements.length) await c.env.DB.batch(statements);
  await writeCollabLog(c.env.DB, user, "FINDING_DRAFTS_SAVED", `Menyimpan ${raw.length} draft temuan`, report.id, { version: report.content_version });
  return c.json({ data: await loadDrafts(c.env.DB, report.id), message: "Draft temuan disimpan" });
});

// ---------------------------------------------------------------------------
// Collaborator per report (editor/commenter/viewer).
// ---------------------------------------------------------------------------
const COLLAB_ROLES = ["editor", "commenter", "viewer"] as const;

function canManageCollaborators(user: Env["Variables"]["user"], report: ReportRow): boolean {
  return isManager(user) || isSupervisor(user) || report.created_by === user.id || report.lead_author_id === user.id;
}

async function collaboratorRole(db: D1Database, reportId: string, userId: string): Promise<string | null> {
  const row = await db.prepare("SELECT access_role FROM report_collaborators WHERE report_id = ? AND user_id = ?")
    .bind(reportId, userId).first<{ access_role: string }>();
  return row?.access_role ?? null;
}

app.get("/:id/collaborators", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT rc.user_id, rc.access_role, rc.created_at, u.nama, u.jabatan
     FROM report_collaborators rc JOIN users u ON u.id = rc.user_id
     WHERE rc.report_id = ? ORDER BY rc.created_at ASC`
  ).bind(report.id).all();
  return c.json({ data: rows.results ?? [], can_manage: canManageCollaborators(gate.user, report) });
});

app.post("/:id/collaborators", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (!canManageCollaborators(user, report)) return c.json({ message: "Hanya pemilik/lead/Supervisor/Manager yang dapat mengundang kolaborator" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const userId = String(body.user_id || "");
  const accessRole = String(body.access_role || "viewer");
  if (!userId) return c.json({ message: "Pilih pengguna" }, 400);
  if (!(COLLAB_ROLES as readonly string[]).includes(accessRole)) return c.json({ message: "Peran kolaborator tidak valid" }, 400);
  const target = await c.env.DB.prepare("SELECT id, nama FROM users WHERE id = ? AND is_active = 1 AND is_demo = ?")
    .bind(userId, demoFlag(user)).first<{ id: string; nama: string }>();
  if (!target) return c.json({ message: "Pengguna tidak ditemukan atau tidak aktif" }, 400);
  await c.env.DB.prepare(
    `INSERT INTO report_collaborators (report_id, user_id, access_role, invited_by, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(report_id, user_id) DO UPDATE SET access_role = excluded.access_role`
  ).bind(report.id, userId, accessRole, user.id, new Date().toISOString()).run();
  await writeCollabLog(c.env.DB, user, "COLLABORATOR_INVITED", `Mengundang ${target.nama} sebagai ${accessRole}`, report.id, { version: report.content_version });
  return c.json({ message: `Kolaborator ${target.nama} disimpan sebagai ${accessRole}` }, 201);
});

app.delete("/:id/collaborators/:userId", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (!canManageCollaborators(user, report)) return c.json({ message: "Akses ditolak" }, 403);
  const targetId = c.req.param("userId") ?? "";
  await c.env.DB.prepare("DELETE FROM report_collaborators WHERE report_id = ? AND user_id = ?").bind(report.id, targetId).run();
  await writeCollabLog(c.env.DB, user, "COLLABORATOR_REMOVED", `Menghapus kolaborator ${targetId}`, report.id, { version: report.content_version });
  return c.json({ message: "Kolaborator dihapus" });
});

// ---------------------------------------------------------------------------
// Realtime editor A4 (Langkah 8): upgrade WebSocket ke Durable Object room
// per laporan. Gerbang sama dengan PUT a4-content (hak editor + status draft).
// ---------------------------------------------------------------------------

app.get("/:id/realtime", async (c) => {
  if ((c.req.header("Upgrade") ?? "").toLowerCase() !== "websocket") {
    return c.json({ message: "Realtime membutuhkan WebSocket" }, 426);
  }
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan terkunci; realtime hanya untuk draft" }, 409);
  const myCollabRole = await collaboratorRole(c.env.DB, report.id, user.id);
  if (!canManageCollaborators(user, report) && myCollabRole !== "editor") {
    return c.json({ message: "Anda tidak memiliki akses editor pada laporan ini" }, 403);
  }
  const namespace = c.env.REPORT_COLLAB;
  if (!namespace) return c.json({ message: "Realtime belum aktif di server ini" }, 503);
  const stub = namespace.get(namespace.idFromName(`report:${report.id}`));
  return stub.fetch(c.req.url, { headers: c.req.header() });
});

// ---------------------------------------------------------------------------
// Autosave editor A4 (Langkah 2): TipTap JSON di D1 + optimistic locking.
// ---------------------------------------------------------------------------

app.get("/:id/a4-content", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const section = await c.env.DB.prepare(
    "SELECT content_json, version, status, updated_by, updated_at FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(report.id, A4_SECTION_KEY).first<any>();
  let content: unknown = null;
  if (section?.content_json) { try { content = JSON.parse(section.content_json); } catch { content = null; } }
  return c.json({
    data: section ? { content_json: content, version: section.version, status: section.status, updated_by: section.updated_by, updated_at: section.updated_at } : null,
    report_status: report.status,
  });
});

app.put("/:id/a4-content", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan terkunci; buat revisi untuk mengubah" }, 409);
  const myCollabRole = await collaboratorRole(c.env.DB, report.id, user.id);
  if (!canManageCollaborators(user, report) && myCollabRole !== "editor") {
    return c.json({ message: "Anda tidak memiliki akses editor pada laporan ini" }, 403);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  if (body.content_json === undefined) return c.json({ message: "content_json wajib diisi" }, 400);
  const contentText = typeof body.content_json === "string" ? body.content_json : JSON.stringify(body.content_json);
  if (contentText.length > 2 * 1024 * 1024) return c.json({ message: "Konten editor terlalu besar" }, 413);
  const expected = Number(body.expected_version);
  if (!Number.isInteger(expected) || expected < 0) return c.json({ message: "expected_version tidak valid" }, 400);

  const existing = await c.env.DB.prepare(
    "SELECT id, version FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(report.id, A4_SECTION_KEY).first<{ id: string; version: number }>();
  const now = new Date().toISOString();
  if (existing) {
    if (existing.version !== expected) {
      return c.json({ message: "Versi konten berubah. Muat ulang versi server.", current_version: existing.version }, 409);
    }
    const updated = await c.env.DB.prepare(
      "UPDATE report_sections SET content_json = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?"
    ).bind(contentText, user.id, now, existing.id, expected).run();
    if ((updated.meta?.changes ?? 0) < 1) return c.json({ message: "Versi konten berubah. Muat ulang versi server." }, 409);
  } else {
    if (expected !== 0) return c.json({ message: "Konten server belum ada; expected_version harus 0", current_version: 0 }, 409);
    await c.env.DB.prepare(
      `INSERT INTO report_sections (id, report_id, section_key, section_type, owner_user_id, content_json, status, version, updated_by, updated_at)
       VALUES (?, ?, ?, 'editor', ?, ?, 'draft', 1, ?, ?)`
    ).bind(crypto.randomUUID(), report.id, A4_SECTION_KEY, user.id, contentText, user.id, now).run();
  }
  await c.env.DB.prepare("UPDATE audit_reports SET content_version = content_version + 1, updated_at = ? WHERE id = ?")
    .bind(now, report.id).run();
  await writeCollabLog(c.env.DB, user, "A4_CONTENT_EDITED", "Mengedit konten editor A4", report.id, { version: expected + 1, sectionKey: A4_SECTION_KEY });
  return c.json({ data: { version: expected + 1, updated_at: now }, message: "Konten editor tersimpan" });
});

// ---------------------------------------------------------------------------
// Kolaborasi section (soft lock ala OneDrive, asinkron)
// ---------------------------------------------------------------------------

async function loadSection(db: D1Database, reportId: string, key: string) {
  return db.prepare(
    `SELECT s.*, ou.nama AS owner_name, ou.canonical_role AS owner_canonical, ou.job_level AS owner_job_level, ou.role AS owner_role,
            lu.nama AS lock_name, lu.canonical_role AS lock_canonical, lu.job_level AS lock_job_level, lu.role AS lock_role,
            uu.nama AS updated_by_name
     FROM report_sections s
     LEFT JOIN users ou ON ou.id = s.owner_user_id
     LEFT JOIN users lu ON lu.id = s.lock_user_id
     LEFT JOIN users uu ON uu.id = s.updated_by
     WHERE s.report_id = ? AND s.section_key = ?`
  ).bind(reportId, key).first<any>();
}

app.get("/:id/collab", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const sections = await c.env.DB.prepare(
    `SELECT s.section_key, s.section_type, s.status, s.version, s.owner_user_id, s.lock_user_id, s.lock_expires_at, s.updated_at,
            ou.nama AS owner_name, lu.nama AS lock_name, uu.nama AS updated_by_name
     FROM report_sections s
     LEFT JOIN users ou ON ou.id = s.owner_user_id
     LEFT JOIN users lu ON lu.id = s.lock_user_id
     LEFT JOIN users uu ON uu.id = s.updated_by
     WHERE s.report_id = ? ORDER BY s.section_key ASC`
  ).bind(report.id).all<any>();
  const noteCounts = await c.env.DB.prepare(
    "SELECT severity, status, COUNT(*) AS n FROM report_review_notes WHERE report_id = ? GROUP BY severity, status"
  ).bind(report.id).all<{ severity: string; status: string; n: number }>();
  let blockerCount = 0;
  let openCount = 0;
  for (const row of noteCounts.results ?? []) {
    if (row.status === "open") {
      openCount += row.n;
      if (row.severity === "blocker") blockerCount += row.n;
    }
  }
  const draftCounts = await c.env.DB.prepare(
    "SELECT COUNT(*) AS total, COALESCE(SUM(CASE WHEN risk_level IS NOT NULL AND risk_level <> '' AND pic_user_id IS NOT NULL AND target_date IS NOT NULL THEN 1 ELSE 0 END), 0) AS complete FROM report_finding_drafts WHERE report_id = ?"
  ).bind(report.id).first<{ total: number; complete: number }>().catch(() => null);
  const signerRows = await c.env.DB.prepare(
    "SELECT slot, status, COUNT(*) AS n FROM document_signatures WHERE entity_type = 'laporan' AND entity_id = ? AND document_version = ? GROUP BY slot, status"
  ).bind(report.id, report.version).all<{ slot: string | null; status: string; n: number }>();
  const activity = await c.env.DB.prepare(
    `SELECT al.user_nama, al.user_role, al.action, al.details, al.section_key, al.entity_version, al.acting_as, al.created_at,
            au.canonical_role AS actor_canonical_role, au.job_level AS actor_job_level, au.role AS actor_role_now
     FROM audit_logs al LEFT JOIN users au ON au.id = al.user_id
     WHERE al.entity_type = 'laporan' AND al.entity_id = ?
     ORDER BY al.created_at DESC LIMIT 10`
  ).bind(report.id).all();
  let signersDraft: unknown[] = [];
  try { signersDraft = report.signers_draft_json ? JSON.parse(report.signers_draft_json) : []; } catch { signersDraft = []; }
  return c.json({
    data: {
      content_version: report.content_version,
      locked_by_review: report.locked_by_review === 1,
      signers_locked: report.signers_locked === 1,
      signers_draft: signersDraft,
      report_status: report.status,
      report_version: report.version,
      sections: sections.results ?? [],
      drafts_total: draftCounts?.total ?? 0,
      drafts_complete: draftCounts?.complete ?? 0,
      review_notes: { open: openCount, blocker: blockerCount },
      signers_summary: signerRows.results ?? [],
      activity: activity.results ?? [],
    },
  });
});

// ---------------------------------------------------------------------------
// Review notes & alur review
// ---------------------------------------------------------------------------

const SEVERITIES = ["info", "minor", "blocker"] as const;

app.post("/:id/review/notes", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const sectionKey = String(body.section_key || "").trim();
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
  const severity = String(body.severity || "info");
  if (!SECTION_KEY_RE.test(sectionKey)) return c.json({ message: "Kunci section tidak valid" }, 400);
  if (!note) return c.json({ message: "Catatan wajib diisi" }, 400);
  if (!(SEVERITIES as readonly string[]).includes(severity)) {
    return c.json({ message: "Severity tidak valid" }, 400);
  }
  let parentId: string | null = null;
  if (body.parent_id) {
    const parent = await c.env.DB.prepare(
      "SELECT id FROM report_review_notes WHERE id = ? AND report_id = ? AND section_key = ?"
    ).bind(String(body.parent_id), report.id, sectionKey).first();
    if (!parent) return c.json({ message: "Catatan induk tidak ditemukan pada section ini" }, 400);
    parentId = String(body.parent_id);
  }
  // Catatan baru hanya Supervisor/Manager; balasan (parent_id) boleh Staff.
  if (!parentId && role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat membuat catatan review baru" }, 403);
  }
  const finalSeverity = parentId && role === "staff_auditor" ? "info" : severity;
  const noteId = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      "INSERT INTO report_review_notes (id, report_id, section_key, reviewer_id, parent_id, note, severity, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)"
    ).bind(noteId, report.id, sectionKey, user.id, parentId, note, finalSeverity, now),
  ];
  if (finalSeverity === "blocker") {
    statements.push(
      c.env.DB.prepare(
        `INSERT INTO report_sections (id, report_id, section_key, section_type, content_json, status, version, updated_at)
         VALUES (?, ?, ?, 'text', '{}', 'needs_revision', 1, ?)
         ON CONFLICT(report_id, section_key) DO UPDATE SET status = 'needs_revision', updated_at = excluded.updated_at`
      ).bind(crypto.randomUUID(), report.id, sectionKey, now)
    );
  }
  await c.env.DB.batch(statements);
  await writeCollabLog(c.env.DB, user, "REVIEW_NOTE_CREATED",
    `Catatan review ${severity} pada section ${sectionKey}: ${note.slice(0, 160)}`, report.id, { sectionKey, version: report.content_version });
  return c.json({ id: noteId, message: "Catatan review dibuat" }, 201);
});

app.get("/:id/review/notes", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const sectionKey = c.req.query("section") || "";
  const status = c.req.query("status") || "";
  const where = ["report_id = ?"];
  const binds: unknown[] = [report.id];
  if (sectionKey) { where.push("section_key = ?"); binds.push(sectionKey); }
  if (status) { where.push("status = ?"); binds.push(status); }
  const rows = await c.env.DB.prepare(
    `SELECT n.*, u.nama AS reviewer_name, u.role AS reviewer_role, u.job_level AS reviewer_job_level, u.canonical_role AS reviewer_canonical,
            ru.nama AS resolved_by_name
     FROM report_review_notes n
     LEFT JOIN users u ON u.id = n.reviewer_id
     LEFT JOIN users ru ON ru.id = n.resolved_by
     WHERE ${where.join(" AND ")} ORDER BY n.created_at ASC LIMIT 200`
  ).bind(...binds).all();
  return c.json({ data: rows.results ?? [] });
});

async function loadNote(db: D1Database, reportId: string, noteId: string) {
  return db.prepare("SELECT * FROM report_review_notes WHERE id = ? AND report_id = ?").bind(noteId, reportId).first<any>();
}

app.post("/:id/review/notes/:noteId/resolve", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const note = await loadNote(c.env.DB, report.id, c.req.param("noteId"));
  if (!note) return c.json({ message: "Catatan tidak ditemukan" }, 404);
  const section = await loadSection(c.env.DB, report.id, note.section_key);
  const leadId = report.lead_author_id ?? report.created_by;
  const allowed = role === "supervisor" || role === "manager" || user.id === section?.owner_user_id || user.id === leadId;
  if (!allowed) return c.json({ message: "Hanya pemilik section, lead author, Supervisor, atau Manager yang dapat menyelesaikan catatan" }, 403);
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE report_review_notes SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?")
    .bind(user.id, now, note.id).run();
  await writeCollabLog(c.env.DB, user, "REVIEW_NOTE_RESOLVED",
    `Menyelesaikan catatan review section ${note.section_key}`, report.id, { sectionKey: note.section_key, version: report.content_version });
  return c.json({ message: "Catatan ditandai selesai" });
});

app.post("/:id/review/notes/:noteId/reopen", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  if (role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat membuka kembali catatan" }, 403);
  }
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const note = await loadNote(c.env.DB, report.id, c.req.param("noteId"));
  if (!note) return c.json({ message: "Catatan tidak ditemukan" }, 404);
  await c.env.DB.prepare("UPDATE report_review_notes SET status = 'open', resolved_by = NULL, resolved_at = NULL WHERE id = ?")
    .bind(note.id).run();
  await writeCollabLog(c.env.DB, user, "REVIEW_NOTE_REOPENED",
    `Membuka kembali catatan review section ${note.section_key}`, report.id, { sectionKey: note.section_key, version: report.content_version });
  return c.json({ message: "Catatan dibuka kembali" });
});

async function setReviewLock(c: Context<Env>, mode: "start" | "return" | "complete") {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  if (role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat mengelola sesi review" }, 403);
  }
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const now = new Date().toISOString();
  if (mode === "complete") {
    const blocker = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM report_review_notes WHERE report_id = ? AND status = 'open' AND severity = 'blocker'"
    ).bind(report.id).first<{ n: number }>();
    if ((blocker?.n ?? 0) > 0) {
      return c.json({ message: "Review belum dapat diselesaikan: masih ada catatan blocker terbuka" }, 409);
    }
  }
  const locked = mode === "start" ? 1 : 0;
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare("UPDATE audit_reports SET locked_by_review = ?, updated_at = ? WHERE id = ?").bind(locked, now, report.id),
  ];
  if (mode === "start") {
    statements.push(c.env.DB.prepare(
      "UPDATE report_sections SET status = 'in_review', updated_at = ? WHERE report_id = ? AND status IN ('draft','ready_for_review')"
    ).bind(now, report.id));
  }
  if (mode === "return") {
    statements.push(c.env.DB.prepare(
      "UPDATE report_sections SET status = 'needs_revision', updated_at = ? WHERE report_id = ? AND status IN ('in_review','approved')"
    ).bind(now, report.id));
  }
  await c.env.DB.batch(statements);
  const action = mode === "start" ? "REVIEW_STARTED" : mode === "return" ? "REVIEW_RETURNED" : "REVIEW_COMPLETED";
  await writeCollabLog(c.env.DB, user, action,
    mode === "start" ? "Memulai sesi review; pengeditan staff ditutup"
      : mode === "return" ? "Mengembalikan laporan ke penulis untuk revisi"
      : "Menyelesaikan review laporan",
    report.id, { version: report.content_version });
  return c.json({ message: mode === "start" ? "Sesi review dimulai" : mode === "return" ? "Laporan dikembalikan untuk revisi" : "Review selesai" });
}

app.post("/:id/review/start", async (c) => setReviewLock(c, "start"));
app.post("/:id/review/return", async (c) => setReviewLock(c, "return"));
app.post("/:id/review/complete", async (c) => setReviewLock(c, "complete"));

// ---------------------------------------------------------------------------
// Tabel naratif & kolom ringkasan laporan
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Konfigurasi slot tanda tangan format (Supervisor susun, Manager setujui)
// ---------------------------------------------------------------------------

function parseJsonSafe(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  try { return JSON.parse(value); } catch { return value; }
}

async function getSlotsMeta(db: D1Database): Promise<{ approved_by: string | null; approved_at: string | null; version: number }> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'report_signature_slots_meta'").first<{ value: string }>();
  if (!row) return { approved_by: null, approved_at: null, version: 1 };
  try {
    const parsed = JSON.parse(row.value) as { approved_by?: unknown; approved_at?: unknown; version?: unknown };
    return {
      approved_by: typeof parsed.approved_by === "string" ? parsed.approved_by : null,
      approved_at: typeof parsed.approved_at === "string" ? parsed.approved_at : null,
      version: Number.isInteger(Number(parsed.version)) && Number(parsed.version) > 0 ? Number(parsed.version) : 1,
    };
  } catch {
    return { approved_by: null, approved_at: null, version: 1 };
  }
}

async function saveSlotsMeta(db: D1Database, meta: { approved_by: string | null; approved_at: string | null; version: number }, updatedBy: string) {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('report_signature_slots_meta', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(meta), updatedBy, new Date().toISOString()).run();
}

app.get("/signature-slots", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const rows = await c.env.DB.prepare(
    "SELECT * FROM report_format_signature_slots WHERE report_format_id = 'default' ORDER BY document_type ASC, sort_order ASC"
  ).all();
  return c.json({ data: rows.results ?? [], meta: await getSlotsMeta(c.env.DB) });
});

app.put("/signature-slots", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  if (role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat menyusun slot tanda tangan" }, 403);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  const slotsRaw = Array.isArray(body.slots) ? body.slots : [];
  if (!slotsRaw.length || slotsRaw.length > 50) return c.json({ message: "Isi 1–50 konfigurasi slot" }, 400);
  const statements: D1PreparedStatement[] = [];
  for (const raw of slotsRaw) {
    const id = String(raw?.id || "");
    const existing = await c.env.DB.prepare("SELECT id FROM report_format_signature_slots WHERE id = ?").bind(id).first();
    if (!existing) return c.json({ message: `Slot tidak ditemukan: ${id || "(kosong)"}` }, 400);
    const min = Number(raw.min_signers);
    const max = Number(raw.max_signers);
    if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || max > 10) {
      return c.json({ message: "Rentang signer tidak valid (min 0–10, max ≥ min)" }, 400);
    }
    const position = String(raw.position || "akhir_dokumen");
    if (!["sebelum_lampiran", "akhir_dokumen", "akhir_memo"].includes(position)) {
      return c.json({ message: "Posisi TTD tidak valid (cover/header/footer/tabel tidak diperbolehkan)" }, 400);
    }
    const layout = String(raw.layout || "4col");
    if (!["4col", "2x2", "memo"].includes(layout)) return c.json({ message: "Layout TTD tidak valid" }, 400);
    const label = typeof raw.label === "string" ? raw.label.trim().slice(0, 120) : "";
    if (!label) return c.json({ message: "Label slot wajib diisi" }, 400);
    const columnSpan = Number(raw.column_span ?? 1);
    if (!Number.isInteger(columnSpan) || columnSpan < 1 || columnSpan > 4) {
      return c.json({ message: "Lebar kolom TTD harus 1–4" }, 400);
    }
    const widthMm = Number(raw.signature_width_mm ?? 40);
    const heightMm = Number(raw.signature_height_mm ?? 25);
    if (!Number.isInteger(widthMm) || widthMm < 20 || widthMm > 80) {
      return c.json({ message: "Lebar tanda tangan harus 20–80 mm" }, 400);
    }
    if (!Number.isInteger(heightMm) || heightMm < 15 || heightMm > 40) {
      return c.json({ message: "Tinggi tanda tangan harus 15–40 mm" }, 400);
    }
    const alignment = String(raw.alignment ?? "center");
    if (!["left", "center", "right"].includes(alignment)) {
      return c.json({ message: "Perataan TTD tidak valid" }, 400);
    }
    statements.push(c.env.DB.prepare(
      "UPDATE report_format_signature_slots SET label = ?, min_signers = ?, max_signers = ?, layout = ?, position = ?, column_span = ?, signature_width_mm = ?, signature_height_mm = ?, alignment = ?, sort_order = ? WHERE id = ?"
    ).bind(label, min, max, layout, position, columnSpan, widthMm, heightMm, alignment, Number.isInteger(Number(raw.sort_order)) ? Number(raw.sort_order) : 0, id));
  }
  await c.env.DB.batch(statements);
  const meta = await getSlotsMeta(c.env.DB);
  await saveSlotsMeta(c.env.DB, { approved_by: null, approved_at: null, version: meta.version + 1 }, user.id);
  await writeLog(c.env.DB, user, "SIGNATURE_SLOTS_UPDATED", `Menyusun konfigurasi slot TTD format (draf v${meta.version + 1})`);
  return c.json({ message: "Konfigurasi slot disimpan sebagai draf" });
});

app.post("/signature-slots/approve", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const body = await c.req.json<any>().catch(() => ({}));
  const acting = await resolveActing(c.env.DB, user, body.acting_as, body.delegation_id);
  if (!acting.ok) return c.json({ message: acting.message }, 400);
  if (role !== "manager" && role !== "admin" && acting.actingAs !== "manager") {
    return c.json({ message: "Hanya Manager (atau Supervisor acting berdelegasi) yang dapat menyetujui slot TTD" }, 403);
  }
  const meta = await getSlotsMeta(c.env.DB);
  const now = new Date().toISOString();
  await saveSlotsMeta(c.env.DB, { approved_by: user.id, approved_at: now, version: meta.version }, user.id);
  await writeLog(c.env.DB, user, "SIGNATURE_SLOTS_APPROVED",
    `Menyetujui konfigurasi slot TTD format v${meta.version}${acting.actingAs ? ` sebagai ${acting.actingAs}` : ""}`);
  return c.json({ message: "Konfigurasi slot TTD disetujui" });
});

// ---------------------------------------------------------------------------
// Riwayat versi (Langkah 5): metadata D1, konten versi di R2.
// ---------------------------------------------------------------------------
function versionContentOverride(body: any): string | undefined {
  const value = body?.content_json;
  if (value === undefined || value === null) return undefined;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length <= 2 * 1024 * 1024 ? text : undefined;
}

app.post("/:id/versions", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const label = String(body.label ?? "").trim().slice(0, 200);
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  const created = await createVersionSnapshot(c.env.DB, c.env.EVIDENCE_BUCKET, report, user, label, reason, versionContentOverride(body));
  await writeCollabLog(c.env.DB, user, "REPORT_VERSION_CREATED",
    `Membuat versi ${created.version_no}${label ? `: ${label}` : ""}`, report.id, { version: created.version_no });
  return c.json({ data: created, message: `Versi ${created.version_no} dibuat` }, 201);
});

app.get("/:id/versions", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const rows = await c.env.DB.prepare(
    `SELECT rv.id, rv.version_no, rv.label, rv.reason, rv.content_hash, rv.created_at, u.nama AS created_by_nama
     FROM report_versions rv LEFT JOIN users u ON u.id = rv.created_by
     WHERE rv.report_id = ? ORDER BY rv.version_no DESC LIMIT 100`
  ).bind(report.id).all();
  return c.json({ data: rows.results ?? [] });
});

app.get("/:id/versions/:versionId", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const version = await c.env.DB.prepare(
    "SELECT * FROM report_versions WHERE id = ? AND report_id = ?"
  ).bind(c.req.param("versionId") ?? "", report.id).first<any>();
  if (!version) return c.json({ message: "Versi tidak ditemukan" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(version.content_key);
  if (!object) return c.json({ message: "Konten versi tidak ditemukan di storage" }, 404);
  let content: unknown = null;
  try { content = JSON.parse(await object.text()); } catch { content = null; }
  return c.json({
    data: {
      id: version.id, version_no: version.version_no, label: version.label, reason: version.reason,
      content_hash: version.content_hash, created_at: version.created_at, content_json: content,
    },
  });
});

app.post("/:id/versions/:versionId/restore", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan terkunci; restore hanya untuk draft" }, 409);
  const version = await c.env.DB.prepare(
    "SELECT * FROM report_versions WHERE id = ? AND report_id = ?"
  ).bind(c.req.param("versionId") ?? "", report.id).first<any>();
  if (!version) return c.json({ message: "Versi tidak ditemukan" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(version.content_key);
  if (!object) return c.json({ message: "Konten versi tidak ditemukan di storage" }, 404);
  const content = await object.text();
  // Restore tidak menghapus versi setelahnya: snapshot keadaan sekarang dibuat sebagai versi baru.
  const restoreBody = await c.req.json<any>().catch(() => ({}));
  await createVersionSnapshot(c.env.DB, c.env.EVIDENCE_BUCKET, report, user, "Sebelum restore", `Restore ke versi ${version.version_no}`, versionContentOverride(restoreBody));
  const now = new Date().toISOString();
  const section = await c.env.DB.prepare(
    "SELECT id, version FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(report.id, A4_SECTION_KEY).first<{ id: string; version: number }>();
  if (section) {
    await c.env.DB.prepare("UPDATE report_sections SET content_json = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?")
      .bind(content, user.id, now, section.id).run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO report_sections (id, report_id, section_key, section_type, owner_user_id, content_json, status, version, updated_by, updated_at)
       VALUES (?, ?, ?, 'editor', ?, ?, 'draft', 1, ?, ?)`
    ).bind(crypto.randomUUID(), report.id, A4_SECTION_KEY, user.id, content, user.id, now).run();
  }
  await c.env.DB.prepare("UPDATE audit_reports SET content_version = content_version + 1, updated_at = ? WHERE id = ?")
    .bind(now, report.id).run();
  await writeCollabLog(c.env.DB, user, "REPORT_VERSION_RESTORED",
    `Memulihkan versi ${version.version_no} sebagai konten baru`, report.id, { version: version.version_no });
  return c.json({ message: `Versi ${version.version_no} dipulihkan sebagai konten baru` });
});

// GET /api/laporan/:id/render — ambil data lengkap untuk render format KCP 100%
app.get("/laporan/:id/render", async (c: Context<Env, "route">) => {
  const user = c.get("user");
  const reportId = c.req.param("id") as string;

  // Load laporan
  const report = await loadReport(c.env.DB, user, reportId);
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);

  // Cek akses sederhana
  if (user) {
    const canonical = canonicalOf(user);
    const isSuper = isSupervisor(user);
    const isMan = isManager(user);
    const isAdmin = canonical === "admin";
    if (!isSuper && !isMan && !isAdmin) {
      return c.json({ message: "Akses ditolak" }, 403);
    }
  }

  // Load assignment
  let assignment: any = null;
  if (report.assignment_id) {
    const assignmentRow = await c.env.DB.prepare(
      "SELECT * FROM audit_assignments WHERE id = ? AND deleted_at IS NULL"
    ).bind(report.assignment_id).first<{ [key: string]: any }>();
    assignment = assignmentRow ?? null;
  }

  // Load findings
  let findings: any[] = [];
  if (report.findings_json) {
    try {
      findings = JSON.parse(report.findings_json);
    } catch { findings = []; }
  }

  // Load signatures
  let signatures: any[] = [];
  if (report.signers_draft_json) {
    try {
      signatures = JSON.parse(report.signers_draft_json);
    } catch { signatures = []; }
  }

  // Load collab
  let collab: any = null;
  if (report.collab_id) {
    collab = await getCollabSnapshot(c.env.DB, report.collab_id);
  }

  // Bangun format KCP menggunakan modul terpisah
  const kcpData = buildKCPReportFormat({
    report,
    assignment,
    findings,
    signatures,
    collab,
    user,
    canonicalRole: () => canonicalOf(user),
  });
  return c.json(kcpData);
});

// Fungsi bantu: GET Assignment dari DB
async function getAssignment(db: D1Database, id: string): Promise<any | null> {
  const row = await db.prepare("SELECT * FROM audit_assignments WHERE id = ? AND deleted_at IS NULL").bind(id).first<{ [key: string]: any }>();
  return row ?? null;
}

// Fungsi bantu: GET Collab Snapshot dari DB
async function getCollabSnapshot(db: D1Database, collab_id: string): Promise<any> {
  const row = await db.prepare("SELECT * FROM report_collab WHERE id = ?").bind(collab_id).first<{ [key: string]: any }>();
  return row ?? null;
}

export default app;
