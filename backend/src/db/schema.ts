import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  nama: text("nama").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  departemen: text("departemen"),
  isActive: integer("is_active").notNull().default(1),
  approvalStatus: text("approval_status").notNull().default("approved"),
  isDeleted: integer("is_deleted").notNull().default(0),
  createdAt: text("created_at").notNull(),
}, (table) => [
  check("users_role_check", sql`${table.role} IN ('Admin', 'Auditor', 'PIC')`),
]);

export const findings = sqliteTable("findings", {
  id: text("id").primaryKey(),
  nomor: text("nomor").notNull().unique(),
  noLaporan: text("no_laporan"),
  periode: text("periode"),
  namaPt: text("nama_pt"),
  judul: text("judul").notNull(),
  deskripsi: text("deskripsi").notNull(),
  faktorPenyebab: text("faktor_penyebab"),
  indikasiRisiko: text("indikasi_risiko"),
  rekomendasi: text("rekomendasi"),
  actionPlan: text("action_plan"),
  tipeRisiko: text("tipe_risiko"),
  nilaiTemuan: real("nilai_temuan").default(0),
  prioritas: text("prioritas").notNull().default("Sedang"),
  status: text("status").notNull().default("Open"),
  createdBy: text("created_by").notNull().references(() => users.id),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at"),
  archivedAt: text("archived_at"),
}, (table) => [
  check("findings_prioritas_check", sql`${table.prioritas} IN ('Tinggi', 'Sedang', 'Rendah')`),
  check("findings_status_check", sql`${table.status} IN ('Open', 'In Progress', 'Menunggu Verifikasi', 'Perlu Perbaikan', 'Closed')`),
  index("findings_status_idx").on(table.status),
  index("findings_created_by_idx").on(table.createdBy),
  index("findings_prioritas_idx").on(table.prioritas),
  index("findings_nomor_idx").on(table.nomor),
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
}, (table) => [
  check("action_plans_jenis_check", sql`${table.jenis} IN ('Korektif', 'Preventif')`),
  check("action_plans_status_check", sql`${table.status} IN ('Belum Jalan', 'Jalan', 'Selesai', 'Terverifikasi', 'Perlu Perbaikan')`),
  index("action_plans_pic_idx").on(table.picId),
  index("action_plans_finding_idx").on(table.findingId),
  index("action_plans_deadline_idx").on(table.targetTanggal),
  index("action_plans_status_idx").on(table.status),
]);

export const evidenceFiles = sqliteTable("evidence_files", {
  id: text("id").primaryKey(),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  findingId: text("finding_id").notNull().references(() => findings.id),
  uploadedBy: text("uploaded_by").notNull().references(() => users.id),
  r2Key: text("r2_key").notNull().unique(),
  fileName: text("file_name").notNull(),
  contentType: text("content_type"),
  sizeBytes: integer("size_bytes"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("evidence_plan_idx").on(table.actionPlanId),
]);

export const comments = sqliteTable("comments", {
  id: text("id").primaryKey(),
  findingId: text("finding_id").notNull().references(() => findings.id),
  actionPlanId: text("action_plan_id").references(() => actionPlans.id),
  userId: text("user_id").notNull().references(() => users.id),
  userRole: text("user_role"),
  content: text("content").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("comments_finding_idx").on(table.findingId),
  index("comments_plan_idx").on(table.actionPlanId),
]);

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  userNama: text("user_nama"),
  userRole: text("user_role"),
  action: text("action").notNull(),
  details: text("details"),
  createdAt: text("created_at").notNull(),
});

export const masterPt = sqliteTable("master_pt", {
  id: text("id").primaryKey(),
  nama: text("nama").notNull().unique(),
  createdAt: text("created_at").notNull(),
});

export const loginAttempts = sqliteTable("login_attempts", {
  email: text("email").primaryKey(),
  failedCount: integer("failed_count").notNull().default(0),
  lockedUntil: text("locked_until"),
});

export const loginIpAttempts = sqliteTable("login_ip_attempts", {
  ipHash: text("ip_hash").notNull(),
  windowStart: integer("window_start").notNull(),
  failedCount: integer("failed_count").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.ipHash, table.windowStart] }),
  index("login_ip_attempts_window_idx").on(table.windowStart),
]);

export const passwordResetTokens = sqliteTable("password_reset_tokens", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: text("expires_at").notNull(),
  usedAt: text("used_at"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("password_reset_tokens_user_idx").on(table.userId, table.usedAt),
  index("password_reset_tokens_expiry_idx").on(table.expiresAt),
]);

export const passwordResetAttempts = sqliteTable("password_reset_attempts", {
  ipHash: text("ip_hash").notNull(),
  windowStart: integer("window_start").notNull(),
  requestCount: integer("request_count").notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.ipHash, table.windowStart] }),
  index("password_reset_attempts_window_idx").on(table.windowStart),
]);

export const actionPlanActivities = sqliteTable("action_plan_activities", {
  id: text("id").primaryKey(),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  actorRole: text("actor_role").notNull(),
  activityType: text("activity_type").notNull(),
  detail: text("detail"),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("apa_action_plan_idx").on(table.actionPlanId),
  index("apa_created_at_idx").on(table.createdAt),
  index("apa_actor_role_idx").on(table.actorRole),
]);

export const monthlyCutoffs = sqliteTable("monthly_cutoffs", {
  id: text("id").primaryKey(),
  period: text("period").notNull().unique(),
  periodStart: text("period_start").notNull(),
  periodEnd: text("period_end").notNull(),
  cutoffAt: text("cutoff_at"),
  totalActionPlans: integer("total_action_plans").notNull().default(0),
  followedUpCount: integer("followed_up_count").notNull().default(0),
  notFollowedUpCount: integer("not_followed_up_count").notNull().default(0),
  onProgressCount: integer("on_progress_count").notNull().default(0),
  verifiedInPeriodCount: integer("verified_in_period_count").notNull().default(0),
  totalFindings: integer("total_findings").notNull().default(0),
  findingsAddedCount: integer("findings_added_count"),
  findingsClosedCount: integer("findings_closed_count"),
  findingsOpenCount: integer("findings_open_count"),
  generatedAt: text("generated_at"),
  generationStatus: text("generation_status").notNull().default("Berjalan"),
}, (table) => [
  index("monthly_cutoffs_status_idx").on(table.generationStatus),
]);

export const monthlyCutoffItems = sqliteTable("monthly_cutoff_items", {
  id: text("id").primaryKey(),
  monthlyCutoffId: text("monthly_cutoff_id").notNull().references(() => monthlyCutoffs.id),
  actionPlanId: text("action_plan_id").notNull().references(() => actionPlans.id),
  findingId: text("finding_id").notNull().references(() => findings.id),
  picId: text("pic_id").notNull().references(() => users.id),
  followupFlag: text("followup_flag").notNull(),
  statusAtCutoff: text("status_at_cutoff").notNull(),
  isOnProgress: integer("is_on_progress").notNull(),
  latestPicActivityAt: text("latest_pic_activity_at"),
  verifiedAt: text("verified_at"),
}, (table) => [
  uniqueIndex("monthly_cutoff_item_uq").on(table.monthlyCutoffId, table.actionPlanId),
  index("mci_pic_idx").on(table.picId),
  index("mci_status_idx").on(table.statusAtCutoff),
]);

export const monthlyCutoffCorrections = sqliteTable("monthly_cutoff_corrections", {
  id: text("id").primaryKey(),
  monthlyCutoffId: text("monthly_cutoff_id").notNull().references(() => monthlyCutoffs.id),
  actorUserId: text("actor_user_id").notNull().references(() => users.id),
  reason: text("reason").notNull(),
  beforeJson: text("before_json").notNull(),
  afterJson: text("after_json").notNull(),
  createdAt: text("created_at").notNull(),
}, (table) => [
  index("mcc_cutoff_idx").on(table.monthlyCutoffId, table.createdAt),
]);
