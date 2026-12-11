import { sqliteTable, text, integer, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  nama: text("nama").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  departemen: text("departemen"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  sessionVersion: integer("session_version").notNull().default(1),
  createdAt: text("created_at").notNull(),
}, (t) => [uniqueIndex("users_email_uq").on(t.email)]);

export const findings = sqliteTable("findings", {
  id: text("id").primaryKey(),
  nomor: text("nomor").notNull(),
  noLaporan: text("no_laporan"),
  periode: text("periode"),
  namaPt: text("nama_pt"),
  judul: text("judul").notNull(),
  deskripsi: text("deskripsi").notNull(),
  actionPlan: text("action_plan"),
  faktorPenyebab: text("faktor_penyebab"),
  indikasiRisiko: text("indikasi_risiko"),
  rekomendasi: text("rekomendasi"),
  tipeRisiko: text("tipe_risiko").notNull().default("Operasional"),
  nilaiTemuan: integer("nilai_temuan").notNull().default(0),
  likelihood: integer("likelihood"),
  impact: integer("impact"),
  sumber: text("sumber"),
  tanggalAudit: text("tanggal_audit"),
  prioritas: text("prioritas").notNull().default("Sedang"),
  status: text("status").notNull().default("Open"),
  createdBy: text("created_by").notNull().references(() => users.id),
  verifiedBy: text("verified_by").references(() => users.id),
  verifiedAt: text("verified_at"),
  closedBy: text("closed_by").references(() => users.id),
  closedAt: text("closed_at"),
  revisionNote: text("revision_note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
  archivedAt: text("archived_at"),
}, (t) => [
  uniqueIndex("findings_nomor_uq").on(t.nomor),
  index("findings_status_idx").on(t.status),
  index("findings_created_by_idx").on(t.createdBy),
]);

export const actionPlans = sqliteTable("action_plans", {
  id: text("id").primaryKey(),
  findingId: text("finding_id").notNull().references(() => findings.id),
  tindakan: text("tindakan").notNull(),
  jenis: text("jenis").notNull().default("Korektif"),
  picId: text("pic_id").notNull().references(() => users.id),
  targetTanggal: text("target_tanggal").notNull(),
  status: text("status").notNull().default("Belum Jalan"),
  verifiedBy: text("verified_by").references(() => users.id),
  verifiedAt: text("verified_at"),
  verificationNote: text("verification_note"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
  archivedAt: text("archived_at"),
}, (t) => [
  index("action_plans_pic_idx").on(t.picId),
  index("action_plans_finding_idx").on(t.findingId),
  index("action_plans_deadline_idx").on(t.targetTanggal),
  index("action_plans_status_idx").on(t.status),
]);

export const actionPlanActivities = sqliteTable("action_plan_activities", {
  id: text("id").primaryKey(),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  actorRole: text("actor_role").notNull(),
  activityType: text("activity_type").notNull(),
  detail: text("detail"),
  statusAfter: text("status_after"),
  createdAt: text("created_at").notNull(),
}, (t) => [index("apa_action_plan_idx").on(t.actionPlanId), index("apa_created_at_idx").on(t.createdAt)]);

export const evidenceFiles = sqliteTable("evidence_files", {
  id: text("id").primaryKey(),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  findingId: text("finding_id").notNull().references(() => findings.id),
  uploadedBy: text("uploaded_by").notNull().references(() => users.id),
  r2Key: text("r2_key").notNull(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type"),
  sizeBytes: integer("size_bytes").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("evidence_plan_idx").on(t.actionPlanId), index("evidence_finding_idx").on(t.findingId)]);

export const comments = sqliteTable("comments", {
  id: text("id").primaryKey(),
  findingId: text("finding_id").notNull().references(() => findings.id),
  actionPlanId: text("action_plan_id").references(() => actionPlans.id),
  userId: text("user_id").notNull().references(() => users.id),
  content: text("content").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
  editedAt: text("edited_at"),
  deletedAt: text("deleted_at"),
  deletedBy: text("deleted_by").references(() => users.id),
}, (t) => [index("comments_finding_idx").on(t.findingId), index("comments_plan_idx").on(t.actionPlanId)]);

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  userNama: text("user_nama").notNull(),
  userRole: text("user_role").notNull(),
  action: text("action").notNull(),
  details: text("details").notNull(),
  createdAt: text("created_at").notNull(),
}, (t) => [index("audit_logs_created_idx").on(t.createdAt), index("audit_logs_user_idx").on(t.userId)]);

export const masterPt = sqliteTable("master_pt", {
  id: text("id").primaryKey(),
  nama: text("nama").notNull(),
  createdAt: text("created_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  findingId: text("finding_id").references(() => findings.id),
  actionPlanId: text("action_plan_id").references(() => actionPlans.id),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  isRead: integer("is_read").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (t) => [index("notifications_user_idx").on(t.userId, t.isRead, t.createdAt)]);

export const monthlyCutoffs = sqliteTable("monthly_cutoffs", {
  id: text("id").primaryKey(),
  period: text("period").notNull(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  cutoffAt: text("cutoff_at"),
  totalActionPlans: integer("total_action_plans").notNull().default(0),
  followedUpCount: integer("followed_up_count").notNull().default(0),
  notFollowedUpCount: integer("not_followed_up_count").notNull().default(0),
  onProgressCount: integer("on_progress_count").notNull().default(0),
  verifiedInPeriodCount: integer("verified_in_period_count").notNull().default(0),
  totalFindings: integer("total_findings").notNull().default(0),
  generatedAt: text("generated_at"),
  generationStatus: text("generation_status").notNull().default("Berjalan"),
}, (t) => [uniqueIndex("monthly_cutoffs_period_uq").on(t.period)]);

export const monthlyCutoffItems = sqliteTable("monthly_cutoff_items", {
  id: text("id").primaryKey(),
  monthlyCutoffId: text("monthly_cutoff_id").notNull().references(() => monthlyCutoffs.id),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  findingId: text("finding_id").notNull().references(() => findings.id),
  picId: text("pic_id").notNull().references(() => users.id),
  followupFlag: text("followup_flag").notNull(),
  statusAtCutoff: text("status_at_cutoff").notNull(),
  isOnProgress: integer("is_on_progress", { mode: "boolean" }).notNull(),
  latestPicActivityAt: text("latest_pic_activity_at"),
  verifiedAt: text("verified_at"),
}, (t) => [uniqueIndex("monthly_cutoff_item_uq").on(t.monthlyCutoffId, t.actionPlanId), index("mci_pic_idx").on(t.picId)]);

export const loginAttemptsV2 = sqliteTable("login_attempts_v2", {
  key: text("key").primaryKey(),
  failedCount: integer("failed_count").notNull().default(0),
  lockedUntil: text("locked_until"),
});

export const findingVersions = sqliteTable("finding_versions", {
  id: text("id").primaryKey(),
  findingId: text("finding_id").notNull().references(() => findings.id),
  snapshot: text("snapshot").notNull(),
  changedBy: text("changed_by").references(() => users.id),
  changedByNama: text("changed_by_nama"),
  reason: text("reason"),
  createdAt: text("created_at").notNull(),
}, (t) => [index("finding_versions_finding_idx").on(t.findingId, t.createdAt)]);

export const findingActivities = sqliteTable("finding_activities", {
  id: text("id").primaryKey(),
  findingId: text("finding_id").notNull().references(() => findings.id),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  actorRole: text("actor_role").notNull(),
  activityType: text("activity_type").notNull(),
  detail: text("detail"),
  statusAfter: text("status_after"),
  createdAt: text("created_at").notNull(),
}, (t) => [index("finding_activities_finding_idx").on(t.findingId, t.createdAt)]);
