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

export type Finding = {
  id: string;
  nomor: string;
  judul: string;
  deskripsi: string;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  status: string;
  created_at: string;
  action_plans?: ActionPlan[];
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
  monthly_cutoff: { bulan: string; total: number; closed: number }[];
};
