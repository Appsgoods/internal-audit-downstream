// Definisi skema D1 dengan Drizzle ORM
import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  email: text('email').notNull().unique(),
  password_hash: text('password_hash').notNull(),
  role: text('role').notNull(),
  departemen: text('departemen'),
  is_active: integer('is_active').notNull().default(1),
  created_at: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  emailIdx: index('idx_users_email').on(t.email),
  roleIdx: index('idx_users_role').on(t.role),
}));

export const findings = sqliteTable('findings', {
  id: text('id').primaryKey(),
  nomor: text('nomor').notNull().unique(),
  judul: text('judul').notNull(),
  deskripsi: text('deskripsi'),
  faktor_penyebab: text('faktor_penyebab'),
  indikasi_risiko: text('indikasi_risiko'),
  rekomendasi: text('rekomendasi'),
  prioritas: text('prioritas').notNull().default('Sedang'),
  status: text('status').notNull().default('Open'),
  created_by: text('created_by').notNull().references(() => users.id),
  created_at: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  statusIdx: index('idx_findings_status').on(t.status),
  createdByIdx: index('idx_findings_created_by').on(t.created_by),
  createdAtIdx: index('idx_findings_created_at').on(t.created_at),
}));

export const actionPlans = sqliteTable('action_plans', {
  id: text('id').primaryKey(),
  finding_id: text('finding_id').notNull().references(() => findings.id, { onDelete: 'cascade' }),
  tindakan: text('tindakan').notNull(),
  jenis: text('jenis').notNull().default('Korektif'),
  pic_id: text('pic_id').notNull().references(() => users.id),
  target_tanggal: text('target_tanggal').notNull(),
  status: text('status').notNull().default('Belum Jalan'),
  created_at: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
}, (t) => ({
  picIdx: index('idx_action_plans_pic_id').on(t.pic_id),
  findingIdx: index('idx_action_plans_finding_id').on(t.finding_id),
  statusIdx: index('idx_action_plans_status').on(t.status),
}));

export const actionPlanActivities = sqliteTable('action_plan_activities', {
  id: text('id').primaryKey(),
  action_plan_id: text('action_plan_id').notNull().references(() => actionPlans.id, { onDelete: 'cascade' }),
  actor_user_id: text('actor_user_id').notNull().references(() => users.id),
  actor_role: text('actor_role').notNull(),
  activity_type: text('activity_type').notNull(),
  detail: text('detail'),
  created_at: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const monthlyCutoffs = sqliteTable('monthly_cutoffs', {
  id: text('id').primaryKey(),
  period: text('period').notNull().unique(),
  period_start: text('period_start').notNull(),
  period_end: text('period_end').notNull(),
  cutoff_at: text('cutoff_at').notNull(),
  total_action_plans: integer('total_action_plans').notNull().default(0),
  followed_up_count: integer('followed_up_count').notNull().default(0),
  not_followed_up_count: integer('not_followed_up_count').notNull().default(0),
  on_progress_count: integer('on_progress_count').notNull().default(0),
  verified_in_period_count: integer('verified_in_period_count').notNull().default(0),
  total_findings: integer('total_findings').notNull().default(0),
  generated_at: text('generated_at'),
  generation_status: text('generation_status').notNull().default('Berjalan'),
});

export const monthlyCutoffItems = sqliteTable('monthly_cutoff_items', {
  id: text('id').primaryKey(),
  monthly_cutoff_id: text('monthly_cutoff_id').notNull().references(() => monthlyCutoffs.id, { onDelete: 'cascade' }),
  action_plan_id: text('action_plan_id').notNull().references(() => actionPlans.id),
  finding_id: text('finding_id').notNull().references(() => findings.id),
  pic_id: text('pic_id').notNull().references(() => users.id),
  followup_flag: text('followup_flag').notNull(),
  status_at_cutoff: text('status_at_cutoff').notNull(),
  is_on_progress: integer('is_on_progress').notNull().default(1),
  latest_pic_activity_at: text('latest_pic_activity_at'),
  verified_at: text('verified_at'),
});

export const loginAttempts = sqliteTable('login_attempts', {
  id: text('id').primaryKey(),
  email: text('email').notNull(),
  attempted_at: text('attempted_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
