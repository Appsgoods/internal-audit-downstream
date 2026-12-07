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
  jenis: "Tindak Lanjut";
  pic_id: string;
  pic_nama: string;
  pic_email?: string | null;
  target_tanggal: string;
  status: string;
  evidence_count: number;
  verification_note?: string | null;
  can_archive: number;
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
};

export type EvidenceFile = {
  id: string;
  action_plan_id: string;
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
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  status: string;
  pic_summary?: string;
  action_plan_count?: number;
  verified_action_plan_count?: number;
  created_at: string;
  archived_at?: string | null;
  action_plans?: ActionPlan[];
  evidence_files?: EvidenceFile[];
};

export type DashboardData = {
  role: Role;
  total_findings: number;
  closed_count: number;
  progress_percent: number;
  overdue_count: number;
  high_priority_overdue_count: number;
  verification_queue: Array<{
    action_plan_id: string;
    finding_id: string;
    judul: string;
    prioritas: "Tinggi" | "Sedang" | "Rendah";
    tindakan: string;
    target_tanggal: string;
    submitted_at: string;
    days_waiting: number;
    pic_nama: string;
  }>;
  findings: Record<string, number>;
  prioritas: Record<string, number>;
  risk_types: Record<string, number>;
  action_plans: Record<string, number>;
  recent: Finding[];
  monthly_findings: { bulan: string; total: number; closed: number }[];
  monthly_cutoffs: {
    period: string;
    total_action_plans: number;
    followed_up_count: number;
    not_followed_up_count: number;
    on_progress_count: number;
    verified_in_period_count: number;
    total_findings: number;
    findings_added_count: number | null;
    findings_closed_count: number | null;
    findings_open_count: number | null;
  }[];
};

export type HistoricalCutoffData = {
  id: string;
  judul: string;
  nama_pt: string | null;
  tipe_risiko: string | null;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  historical_status: string;
  created_at: string;
};

export type HistoricalCutoffResponse = {
  data: HistoricalCutoffData[];
  date: string;
  counts: Record<string, number>;
  selected_status: string | null;
  page: number;
  total: number;
  total_pages: number;
  page_size: number;
};

export type AuditLog = {
  id: string;
  user_nama: string;
  user_role: string;
  action: string;
  details: string;
  created_at: string;
};