export type Role = "Admin" | "Auditor" | "PIC";

export type User = {
  id: string;
  nama: string;
  email: string;
  role: Role;
  departemen?: string | null;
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
  content: string;
  created_at: string;
  edited_at?: string | null;
  action_plan_name?: string | null;
};

export type EvidenceFile = {
  id: string;
  file_name: string;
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
  likelihood?: number | null;
  impact?: number | null;
  sumber?: string | null;
  tanggal_audit?: string | null;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  status: string;
  created_at: string;
  action_plans?: ActionPlan[];
  evidence_files?: EvidenceFile[];
  activities?: ActionPlanActivity[];
};

export type DashboardData = {
  role: Role;
  total_findings: number;
  closed_count: number;
  progress_percent: number;
  overdue_count: number;
  findings: Record<string, number>;
  prioritas: Record<string, number>;
  action_plans: Record<string, number>;
  recent: Finding[];
  monthly_cutoff: { bulan: string; total: number; followed_up: number; not_followed_up: number; on_progress: number; verified: number }[];
  aging?: { overdue: number; due_soon: number; on_track: number };
  risk_matrix?: { likelihood: number; impact: number; n: number }[];
  worklist?: {
    id: string;
    finding_id: string;
    judul: string;
    prioritas: string;
    tindakan: string;
    status: string;
    target_tanggal: string;
    days_overdue: number;
  }[];
};

export type AuditLog = {
  id: string;
  user_nama: string;
  user_role: string;
  action: string;
  details: string;
  created_at: string;
};