export type Role = "Admin" | "Auditor" | "PIC";

export type User = {
  id: string;
  nama: string;
  email: string;
  role: Role;
  departemen?: string | null;
  jabatan?: string | null;
  is_demo?: number;
  access_mode?: string;
  job_level?: string | null;
  canonical_role?: string | null;
};

export type AuditTemplate = {
  id: string;
  kind: string;
  nama: string;
  deskripsi?: string | null;
  konten: string;
  is_active: number;
  sort_order: number;
  signers_json?: string | null;
  created_at: string;
  updated_at: string;
};

export type AuditUniverseItem = {
  id: string;
  nama: string;
  area_audit: string;
  tingkat_risiko: string;
  prioritas?: string | null;
  deskripsi?: string | null;
  is_active: number;
};

export type PkptPlan = {
  id: string;
  tahun: number;
  nama: string;
  area_audit: string;
  tujuan?: string | null;
  ruang_lingkup?: string | null;
  jadwal_mulai?: string | null;
  jadwal_selesai?: string | null;
  penanggung_jawab?: string | null;
  status: string;
  universe_id?: string | null;
  universe_nama?: string | null;
};

export type AuditAssignment = {
  id: string;
  pkpt_id?: string | null;
  pkpt_nama?: string | null;
  nomor_surat: string;
  judul: string;
  area_audit: string;
  auditor_id: string;
  auditor_nama?: string;
  team_nama?: string | null;
  team_ids?: string | null;
  tanggal_mulai?: string | null;
  tanggal_selesai?: string | null;
  status: string;
  template_id?: string | null;
  surat_tugas_text?: string | null;
};

export type AuditChecklistItem = {
  id: string;
  program_id: string;
  item_text: string;
  is_done: number;
  done_by?: string | null;
  done_at?: string | null;
  sort_order: number;
};

export type AuditProgram = {
  id: string;
  assignment_id: string;
  template_id?: string | null;
  template_nama?: string | null;
  nama: string;
  items: AuditChecklistItem[];
};

export type MySignatureStatus = {
  has_signature: boolean;
  has_pin: boolean;
  updated_at?: string | null;
  content_type?: string | null;
};

export type SignatureSigner = {
  id: string;
  document_id: string;
  user_id: string;
  user_nama?: string;
  user_email?: string;
  jabatan?: string | null;
  sign_order: number;
  status: string;
  reject_reason?: string | null;
  signed_at?: string | null;
  device?: string | null;
  ip?: string | null;
  signature_key?: string | null;
};

export type SignatureEvent = {
  id: string;
  action: string;
  detail: string;
  user_nama?: string | null;
  device?: string | null;
  ip?: string | null;
  created_at: string;
};

export type SignatureDocument = {
  id: string;
  doc_type: string;
  title: string;
  content: string;
  assignment_id?: string | null;
  template_id?: string | null;
  status: string;
  version: number;
  parent_id?: string | null;
  document_hash?: string | null;
  verify_token?: string | null;
  created_by?: string | null;
  created_by_nama?: string | null;
  created_at: string;
  updated_at: string;
  locked_at?: string | null;
  signers?: SignatureSigner[];
  events?: SignatureEvent[];
  my_signer?: SignatureSigner | null;
  my_turn?: boolean;
  signer_total?: number;
  signer_signed?: number;
  my_status?: string | null;
  my_order?: number | null;
  next_order?: number | null;
};

export type MasterItem = {
  id: string;
  kind: string;
  nama: string;
  kode?: string | null;
  deskripsi?: string | null;
  is_active: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type AuditorProfile = {
  nama: string;
  jabatan: string;
  ringkasan: string;
  skills: string[];
  pengalaman: string[];
  sertifikasi: string[];
};

export type ActionPlan = {
  id: string;
  finding_id: string;
  tindakan: string;
  jenis: string;
  pic_id: string;
  pic_nama: string;
  target_tanggal: string;
  status: string;
  verification_note?: string | null;
  verified_at?: string | null;
};

export type ActionPlanActivity = {
  id: string;
  action_plan_id: string;
  actor_user_id: string;
  actor_role: Role;
  activity_type: string;
  detail: string | null;
  created_at: string;
  actor_nama: string;
  action_plan_name: string;
};

export type Comment = {
  id: string;
  finding_id: string;
  action_plan_id: string | null;
  user_id: string;
  nama: string;
  role: Role;
  job_level?: string | null;
  canonical_role?: string | null;
  content: string;
  created_at: string;
  edited_at?: string | null;
  action_plan_name?: string | null;
  parent_id?: string | null;
};

export type EvidenceFile = {
  id: string;
  file_name: string;
  action_plan_id?: string | null;
  content_type?: string | null;
  size_bytes?: number | null;
  uploaded_by_nama?: string | null;
  created_at: string;
};

export type FindingActivity = {
  id: string;
  finding_id: string;
  actor_user_id: string;
  actor_role: Role;
  activity_type: string;
  detail: string | null;
  status_after?: string | null;
  created_at: string;
  actor_nama: string;
};

export type FindingVersion = {
  id: string;
  changed_by: string | null;
  changed_by_nama: string | null;
  reason: string | null;
  created_at: string;
};

export type VersionChange = {
  field: string;
  label: string;
  current: string;
  version: string;
};

export type SavedView = {
  id: string;
  name: string;
  params: Record<string, string>;
  created_at: string;
};

export type Finding = {
  id: string;
  nomor: string;
  no_laporan: string;
  periode: string;
  nama_pt: string;
  judul: string;
  deskripsi: string;
  action_plan: string;
  tipe_risiko: string;
  nilai_temuan: number;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  status: string;
  created_at: string;
  updated_at?: string | null;
  verified_by?: string | null;
  verified_by_nama?: string | null;
  verified_at?: string | null;
  closed_by?: string | null;
  closed_by_nama?: string | null;
  closed_at?: string | null;
  revision_note?: string | null;
  // Field hasil import massal (kolom 0009 / 0005) — boleh kosong untuk temuan manual
  kriteria?: string | null;
  faktor_penyebab?: string | null;
  indikasi_risiko?: string | null;
  rekomendasi?: string | null;
  risk_level?: string | null;
  tanggal_audit?: string | null;
  urutan?: string | null;
  follow_up_status?: string | null;
  management_response?: string | null;
  department?: string | null;
  pic_name?: string | null;
  done_date?: string | null;
  assignment_id?: string | null;
  assignment_nomor_surat?: string | null;
  assignment_judul?: string | null;
  assignment_area_audit?: string | null;
  custom_values_json?: string | null;
  adhoc_fields_json?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  deleted_by_nama?: string | null;
  deleted_reason?: string | null;
  workflow_status?: string | null;
  action_plans?: ActionPlan[];
  evidence_files?: EvidenceFile[];
  activities?: ActionPlanActivity[];
  finding_activities?: FindingActivity[];
  comment_count?: number;
  plan_total?: number;
  plan_verified?: number;
  plan_waiting?: number;
  last_comment?: string | null;
  last_comment_at?: string | null;
  last_comment_by?: string | null;
};

export type DashboardData = {
  role: Role;
  total_findings: number;
  closed_count: number;
  overdue_count: number;
  findings: Record<string, number>;
  prioritas: Record<string, number>;
  monthly_cutoff: { bulan: string; total: number; followed_up: number; not_followed_up: number; on_progress: number; verified: number }[];
  plans_waiting?: number;
  due_soon?: {
    id: string;
    finding_id: string;
    judul: string;
    tindakan: string;
    status: string;
    target_tanggal: string;
    pic_nama?: string;
    days_until: number;
  }[];
  worklist?: {
    id: string;
    finding_id: string;
    judul: string;
    prioritas: string;
    tindakan: string;
    status: string;
    target_tanggal: string;
    pic_nama?: string;
    days_overdue: number;
  }[];
  per_area?: { label: string; n: number }[];
  per_tipe_risiko?: { label: string; n: number }[];
  per_risk_level?: { label: string; n: number }[];
  top_pic?: { pic_id: string; nama: string; total: number; verified: number; overdue: number }[];
  tren_closed?: { bulan: string; n: number }[];
};

export type AuditLog = {
  id: string;
  user_nama: string;
  user_role: string;
  action: string;
  details: string;
  finding_id?: string | null;
  finding_no_laporan?: string | null;
  finding_judul?: string | null;
  created_at: string;
};