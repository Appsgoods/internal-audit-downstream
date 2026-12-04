export type Role = "Admin" | "Auditor" | "PIC";

export type User = {
  id: string;
  nama: string;
  email: string;
  role: Role;
  departemen?: string | null;
};

export type Finding = {
  id: string;
  nomor: string;
  judul: string;
  prioritas: "Tinggi" | "Sedang" | "Rendah";
  status: string;
  created_at: string;
};

export type DashboardData = {
  monthly_cutoff: { bulan: string; total: number; closed: number }[];
  role: Role;
  total_findings: number;
  closed_count: number;
  progress_percent: number;
  overdue_count: number;
  findings: Record<string, number>;
  prioritas: Record<string, number>;
  action_plans: Record<string, number>;
  recent: Finding[];
};
