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
  pic_user_id?: unknown; pic_name?: unknown; target_date?: unknown; sort_order?: unknown;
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
        (id, report_id, finding_key, finding_id, sort_order, title, cause, impact, risk_level, amount,
         recommendation, management_response, action_plan, pic_user_id, pic_name, target_date, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(report_id, finding_key) DO UPDATE SET
         sort_order = excluded.sort_order, title = excluded.title, cause = excluded.cause, impact = excluded.impact,
         risk_level = excluded.risk_level, amount = excluded.amount, recommendation = excluded.recommendation,
         management_response = excluded.management_response, action_plan = excluded.action_plan,
         pic_user_id = excluded.pic_user_id, pic_name = excluded.pic_name, target_date = excluded.target_date,
         updated_at = excluded.updated_at`
    ).bind(
      existing?.id ?? crypto.randomUUID(), report.id, key, existing?.finding_id ?? null, index,
      title, String(item.cause ?? "").slice(0, 10000) || null, String(item.impact ?? "").slice(0, 10000) || null,
      risk || null, Number.isFinite(amount) ? amount : 0,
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

async function ensureSection(db: D1Database, reportId: string, key: string, ownerId: string) {
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT OR IGNORE INTO report_sections (id, report_id, section_key, section_type, owner_user_id, content_json, status, version, updated_at)
     VALUES (?, ?, ?, 'text', ?, '{}', 'draft', 1, ?)`
  ).bind(crypto.randomUUID(), reportId, key, ownerId, now).run();
  return loadSection(db, reportId, key);
}

function parseContent(json: string): unknown {
  try { return JSON.parse(json); } catch { return {}; }
}

app.post("/:id/sections/:key/lock", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const key = c.req.param("key");
  if (!SECTION_KEY_RE.test(key)) return c.json({ message: "Kunci section tidak valid" }, 400);
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan final terkunci" }, 409);
  if (report.locked_by_review === 1 && role === "staff_auditor") {
    return c.json({ message: "Laporan sedang direview; pengeditan staff ditutup sementara" }, 409);
  }
  let section = await ensureSection(c.env.DB, report.id, key, user.id);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LOCK_TTL_MS).toISOString();
  if (section.lock_user_id && section.lock_user_id !== user.id && section.lock_expires_at && section.lock_expires_at > now.toISOString()) {
    return c.json({
      message: `Section dikunci oleh ${section.lock_name ?? "pengguna lain"}`,
      locked_by_name: section.lock_name ?? null,
      locked_by_role: canonicalOf({ id: section.lock_user_id ?? "", role: section.lock_role, job_level: section.lock_job_level, canonical_role: section.lock_canonical }),
      expires_at: section.lock_expires_at,
    }, 409);
  }
  await c.env.DB.prepare("UPDATE report_sections SET lock_user_id = ?, lock_expires_at = ?, updated_at = ? WHERE id = ?")
    .bind(user.id, expiresAt, now.toISOString(), section.id).run();
  section = await loadSection(c.env.DB, report.id, key);
  return c.json({ data: { ...section, content_json: parseContent(section.content_json) }, lock_expires_at: expiresAt });
});

app.post("/:id/sections/:key/lock/takeover", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  if (role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya Supervisor atau Manager yang dapat mengambil alih kunci" }, 403);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!reason) return c.json({ message: "Alasan takeover wajib diisi" }, 400);
  const key = c.req.param("key");
  if (!SECTION_KEY_RE.test(key)) return c.json({ message: "Kunci section tidak valid" }, 400);
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  let section = await ensureSection(c.env.DB, report.id, key, user.id);
  const expiresAt = new Date(Date.now() + LOCK_TTL_MS).toISOString();
  const previousLocker = section.lock_name ?? section.lock_user_id ?? "-";
  await c.env.DB.prepare("UPDATE report_sections SET lock_user_id = ?, lock_expires_at = ?, updated_at = ? WHERE id = ?")
    .bind(user.id, expiresAt, new Date().toISOString(), section.id).run();
  await writeCollabLog(c.env.DB, user, "SECTION_LOCK_TAKEN_OVER",
    `Mengambil alih kunci section ${key} dari ${previousLocker}: ${reason}`, report.id, { sectionKey: key, version: report.content_version });
  section = await loadSection(c.env.DB, report.id, key);
  return c.json({ data: section, lock_expires_at: expiresAt });
});

const SECTION_FLOW: Record<string, string[]> = {
  draft: ["ready_for_review"],
  ready_for_review: ["in_review"],
  in_review: ["approved", "needs_revision"],
  needs_revision: ["ready_for_review"],
  approved: [],
};

type TransitionError = { code: 400 | 403 | 409; message: string };

async function sectionTransitionError(
  db: D1Database,
  report: ReportRow,
  key: string,
  next: string,
  actor: { id: string },
  role: string,
  note: string
): Promise<TransitionError | null> {
  const section = await loadSection(db, report.id, key);
  const current = section?.status ?? "draft";
  if (current === next) return { code: 409, message: `Status section sudah ${next}` };
  if (current === "approved" && next === "needs_revision") {
    return { code: 409, message: "Section approved hanya dapat dikembalikan lewat aksi Kembalikan untuk Revisi" };
  }
  if (!(SECTION_FLOW[current] ?? []).includes(next)) {
    return { code: 409, message: `Transisi ${current} → ${next} tidak diizinkan` };
  }
  const ownerId = section?.owner_user_id ?? null;
  const leadId = report.lead_author_id ?? report.created_by;
  if (next === "ready_for_review" && !(actor.id === ownerId || actor.id === leadId || role === "supervisor" || role === "manager")) {
    return { code: 403, message: "Hanya pemilik section, lead author, Supervisor, atau Manager yang dapat mengajukan review" };
  }
  if (next === "in_review" && role !== "supervisor" && role !== "manager" && role !== "admin") {
    return { code: 403, message: "Hanya Supervisor atau Manager yang dapat memulai review section" };
  }
  if ((next === "approved" || next === "needs_revision") && role !== "supervisor" && role !== "manager" && role !== "admin") {
    return { code: 403, message: "Hanya Supervisor atau Manager yang dapat memutuskan hasil review" };
  }
  if (next === "needs_revision" && !note) {
    return { code: 400, message: "Catatan/alasan wajib diisi saat meminta revisi" };
  }
  if (next === "approved") {
    const blocker = await db.prepare(
      "SELECT COUNT(*) AS n FROM report_review_notes WHERE report_id = ? AND section_key = ? AND status = 'open' AND severity = 'blocker'"
    ).bind(report.id, key).first<{ n: number }>();
    if ((blocker?.n ?? 0) > 0) return { code: 409, message: "Masih ada catatan blocker yang belum selesai" };
  }
  return null;
}

app.put("/:id/sections/:key", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const key = c.req.param("key");
  if (!SECTION_KEY_RE.test(key)) return c.json({ message: "Kunci section tidak valid" }, 400);
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan final terkunci" }, 409);
  if (report.locked_by_review === 1 && role === "staff_auditor") {
    return c.json({ message: "Laporan sedang direview; pengeditan staff ditutup sementara" }, 409);
  }
  const section = await loadSection(c.env.DB, report.id, key);
  if (!section) return c.json({ message: "Section tidak ditemukan. Ambil kunci terlebih dahulu." }, 404);
  const nowIso = new Date().toISOString();
  if (section.lock_user_id !== user.id || !section.lock_expires_at || section.lock_expires_at <= nowIso) {
    return c.json({
      message: "Kunci section tidak Anda pegang atau sudah kedaluwarsa",
      locked_by_name: section.lock_name ?? null,
      expires_at: section.lock_expires_at ?? null,
    }, 409);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  if (body.content_json === undefined) return c.json({ message: "content_json wajib diisi" }, 400);
  const expected = Number(body.expected_version);
  if (!Number.isInteger(expected) || expected !== section.version) {
    return c.json({
      message: "Versi section berubah. Muat ulang sebelum menyimpan.",
      current: { version: section.version, content_json: parseContent(section.content_json), updated_by_name: section.updated_by_name ?? null, updated_at: section.updated_at },
    }, 409);
  }
  let nextStatus: string | null = null;
  if (body.status !== undefined) {
    if (!(SECTION_STATUSES as readonly string[]).includes(String(body.status))) {
      return c.json({ message: "Status section tidak valid" }, 400);
    }
    nextStatus = String(body.status);
    const note = String(body.note ?? body.reason ?? "").trim();
    const transitionError = await sectionTransitionError(c.env.DB, report, key, nextStatus, user, role, note);
    if (transitionError) return c.json({ message: transitionError.message }, transitionError.code);
  }
  const contentText = typeof body.content_json === "string" ? body.content_json : JSON.stringify(body.content_json);
  if (contentText.length > 500000) return c.json({ message: "Konten section terlalu besar" }, 413);
  const newVersion = section.version + 1;
  // Simpan memperpanjang heartbeat lock (TTL 5 menit) agar tidak kedaluwarsa di tengah edit.
  const extendedLock = new Date(Date.now() + LOCK_TTL_MS).toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE report_sections SET content_json = ?, status = COALESCE(?, status), version = ?, updated_by = ?, lock_expires_at = ?, updated_at = ? WHERE id = ?"
    ).bind(contentText, nextStatus, newVersion, user.id, extendedLock, nowIso, section.id),
    c.env.DB.prepare("UPDATE audit_reports SET content_version = content_version + 1, updated_at = ? WHERE id = ?")
      .bind(nowIso, report.id),
  ]);
  await writeCollabLog(c.env.DB, user, "SECTION_UPDATED",
    `Memperbarui section ${key} ke versi ${newVersion}`, report.id, { sectionKey: key, version: newVersion });
  const updated = await loadSection(c.env.DB, report.id, key);
  return c.json({ data: { ...updated, content_json: parseContent(updated.content_json) } });
});

app.get("/:id/sections/:key", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const section = await loadSection(c.env.DB, report.id, c.req.param("key") ?? "");
  if (!section) return c.json({ message: "Section tidak ditemukan" }, 404);
  return c.json({ data: { ...section, content_json: parseContent(section.content_json) } });
});

app.post("/:id/sections/:key/unlock", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const key = c.req.param("key");
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const section = await loadSection(c.env.DB, report.id, key);
  if (!section) return c.json({ message: "Section tidak ditemukan" }, 404);
  if (section.lock_user_id !== user.id && role !== "supervisor" && role !== "manager" && role !== "admin") {
    return c.json({ message: "Hanya pemilik kunci, Supervisor, atau Manager yang dapat membuka kunci" }, 403);
  }
  await c.env.DB.prepare("UPDATE report_sections SET lock_user_id = NULL, lock_expires_at = NULL, updated_at = ? WHERE id = ?")
    .bind(new Date().toISOString(), section.id).run();
  return c.json({ message: "Kunci section dibuka" });
});

app.post("/:id/sections/:key/status", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user, role } = gate;
  const key = c.req.param("key");
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const section = await loadSection(c.env.DB, report.id, key);
  if (!section) return c.json({ message: "Section tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const status = String(body.status || "");
  if (!(SECTION_STATUSES as readonly string[]).includes(status)) {
    return c.json({ message: "Status section tidak valid" }, 400);
  }
  const note = String(body.note ?? body.reason ?? "").trim();
  const transitionError = await sectionTransitionError(c.env.DB, report, key, status, user, role, note);
  if (transitionError) return c.json({ message: transitionError.message }, transitionError.code);
  await c.env.DB.prepare("UPDATE report_sections SET status = ?, updated_by = ?, updated_at = ? WHERE id = ?")
    .bind(status, user.id, new Date().toISOString(), section.id).run();
  await writeCollabLog(c.env.DB, user, "SECTION_STATUS_CHANGED",
    `Status section ${key} menjadi ${status}`, report.id, { sectionKey: key, version: report.content_version });
  return c.json({ message: "Status section diperbarui", status });
});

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

async function saveNarrativeTable(c: Context<Env>) {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan final terkunci" }, 409);
  const body = await c.req.json<any>().catch(() => ({}));
  const tableKey = String(body.table_key || "").trim();
  const title = String(body.title || "").trim().slice(0, 200);
  if (!/^[a-z0-9_-]{1,64}$/.test(tableKey)) return c.json({ message: "Kunci tabel naratif tidak valid" }, 400);
  if (!title) return c.json({ message: "Judul tabel naratif wajib diisi" }, 400);
  const columns = Array.isArray(body.columns) ? body.columns : [];
  if (!columns.length || columns.length > 50) return c.json({ message: "Kolom tabel naratif harus 1–50 kolom" }, 400);
  const cleanColumns = columns.map((col: any) => ({
    label: String(col?.label ?? col ?? "").trim().slice(0, 120),
    type: String(col?.type ?? "text").slice(0, 20),
    unit: col?.unit ? String(col.unit).slice(0, 30) : null,
  })).filter((col: { label: string }) => col.label);
  if (cleanColumns.length !== columns.length) return c.json({ message: "Label semua kolom tabel naratif wajib diisi" }, 400);
  const rowsRaw = Array.isArray(body.rows) ? body.rows : [];
  if (rowsRaw.length > 500) return c.json({ message: "Maksimal 500 baris per tabel naratif" }, 400);
  const cleanRows = (rowsRaw as unknown[][]).map((row) =>
    (Array.isArray(row) ? row : []).slice(0, 50).map((cell) =>
      cell === null || typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean" ? cell : String(cell)
    )
  );
  const sortOrder = Number.isInteger(Number(body.sort_order)) ? Number(body.sort_order) : 0;
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO report_narrative_tables (id, report_id, table_key, title, columns_json, rows_json, footnote, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(report_id, table_key) DO UPDATE SET
       title = excluded.title, columns_json = excluded.columns_json, rows_json = excluded.rows_json,
       footnote = excluded.footnote, sort_order = excluded.sort_order,
       deleted_at = NULL, deleted_by = NULL`
  ).bind(
    crypto.randomUUID(), report.id, tableKey, title, JSON.stringify(cleanColumns), JSON.stringify(cleanRows),
    body.footnote ? String(body.footnote).slice(0, 1000) : null, sortOrder, now
  ).run();
  await writeCollabLog(c.env.DB, gate.user, "NARRATIVE_TABLE_SAVED",
    `Menyimpan tabel naratif ${title}`, report.id, { version: report.content_version });
  return c.json({ message: "Tabel naratif disimpan" });
}

app.post("/:id/narrative-tables", saveNarrativeTable);
app.put("/:id/narrative-tables", saveNarrativeTable);

app.delete("/:id/narrative-tables/:tableKey", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  if (report.status !== "draft") return c.json({ message: "Laporan final terkunci" }, 409);
  const tableKey = c.req.param("tableKey") ?? "";
  const existing = await c.env.DB.prepare(
    "SELECT id FROM report_narrative_tables WHERE report_id = ? AND table_key = ? AND deleted_at IS NULL"
  ).bind(report.id, tableKey).first();
  if (!existing) return c.json({ message: "Tabel naratif tidak ditemukan" }, 404);
  await c.env.DB.prepare(
    "UPDATE report_narrative_tables SET deleted_at = ?, deleted_by = ? WHERE report_id = ? AND table_key = ? AND deleted_at IS NULL"
  ).bind(new Date().toISOString(), gate.user.id, report.id, tableKey).run();
  await writeCollabLog(c.env.DB, gate.user, "NARRATIVE_TABLE_DELETED",
    `Mengarsipkan tabel naratif ${tableKey}`, report.id, { version: report.content_version });
  return c.json({ message: "Tabel naratif diarsipkan" });
});

app.post("/:id/summary-columns", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const columnsRaw: unknown[] = Array.isArray(body.columns) ? body.columns : [];
  const columns: string[] = [...new Set(columnsRaw.map((v: unknown) => String(v ?? "").trim().slice(0, 80)).filter((v): v is string => Boolean(v)))];
  if (!columns.length || columns.length > 50) return c.json({ message: "Pilih 1–50 kolom ringkasan" }, 400);

  // Ad-hoc yang masih pending tidak boleh masuk ringkasan laporan.
  let payloadFindingIds: string[] = [];
  try {
    const payload = JSON.parse(report.findings_json) as Array<{ finding_id?: unknown }>;
    payloadFindingIds = payload.map((f) => typeof f.finding_id === "string" ? f.finding_id : "").filter(Boolean);
  } catch { /* payload lama */ }
  for (const findingId of payloadFindingIds) {
    const row = await c.env.DB.prepare("SELECT adhoc_fields_json FROM findings WHERE id = ?").bind(findingId)
      .first<{ adhoc_fields_json: string | null }>();
    if (!row?.adhoc_fields_json) continue;
    try {
      const adhoc = JSON.parse(row.adhoc_fields_json) as Record<string, { status?: string }>;
      for (const col of columns) {
        if (adhoc[col]?.status === "pending") {
          return c.json({ message: `Kolom ad-hoc ${col} masih menunggu persetujuan` }, 400);
        }
      }
    } catch { /* abaikan JSON lama */ }
  }

  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO report_sections (id, report_id, section_key, section_type, owner_user_id, content_json, status, version, updated_by, updated_at)
     VALUES (?, ?, 'summary_columns', 'config', ?, ?, 'draft', 1, ?, ?)
     ON CONFLICT(report_id, section_key) DO UPDATE SET
       content_json = excluded.content_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at, version = report_sections.version + 1`
  ).bind(crypto.randomUUID(), report.id, gate.user.id, JSON.stringify({ columns }), gate.user.id, now).run();
  await writeCollabLog(c.env.DB, gate.user, "SUMMARY_COLUMNS_SAVED",
    `Mengatur kolom ringkasan laporan (${columns.length} kolom)`, report.id, { version: report.content_version });
  return c.json({ data: { columns }, message: "Kolom ringkasan disimpan" });
});

app.get("/:id/narrative-tables", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const report = await loadReport(c.env.DB, gate.user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const rows = await c.env.DB.prepare(
    "SELECT * FROM report_narrative_tables WHERE report_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC"
  ).bind(report.id).all();
  return c.json({
    data: (rows.results ?? []).map((row: any) => ({
      ...row,
      columns_json: parseJsonSafe(row.columns_json),
      rows_json: parseJsonSafe(row.rows_json),
    })),
  });
});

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
app.post("/:id/versions", async (c) => {
  const gate = requireAuditContent(c);
  if (gate instanceof Response) return gate;
  const { user } = gate;
  const report = await loadReport(c.env.DB, user, c.req.param("id") ?? "");
  if (!report) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  const body = await c.req.json<any>().catch(() => ({}));
  const label = String(body.label ?? "").trim().slice(0, 200);
  const reason = String(body.reason ?? "").trim().slice(0, 500);
  const created = await createVersionSnapshot(c.env.DB, c.env.EVIDENCE_BUCKET, report, user, label, reason);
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
  await createVersionSnapshot(c.env.DB, c.env.EVIDENCE_BUCKET, report, user, "Sebelum restore", `Restore ke versi ${version.version_no}`);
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

export default app;
