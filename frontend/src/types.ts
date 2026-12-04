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
  role: Role;
  total_findings: number;
  findings: Record<string, number>;
  action_plans: Record<string, number>;
};
