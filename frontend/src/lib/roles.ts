import type { User } from "../types";

/**
 * Peran efektif pengguna. Akun Manajemen tersimpan sebagai Auditor dengan
 * access_mode='readonly' (menghindari rebuild tabel users di D1); di UI ia
 * tampil sebagai "Manajemen" dan semua mutasi ditolak server.
 */
export function isReadOnly(user: Pick<User, "access_mode"> | null | undefined): boolean {
  return user?.access_mode === "readonly";
}

export function effectiveRole(user: Pick<User, "role" | "access_mode">): string {
  return isReadOnly(user) ? "Manajemen" : user.role;
}

export type CanonicalRole = "staff_auditor" | "supervisor" | "manager" | "auditee_pic" | "admin";

const CANONICAL_ROLES: readonly string[] = ["staff_auditor", "supervisor", "manager", "auditee_pic", "admin"];

/** Peran kanonis master-rilis (kolom baru didahulukan, fallback mapping lama). */
export function canonicalRole(user: Pick<User, "role" | "job_level" | "canonical_role"> | null | undefined): CanonicalRole {
  if (user?.canonical_role && CANONICAL_ROLES.includes(user.canonical_role)) return user.canonical_role as CanonicalRole;
  switch (user?.job_level) {
    case "supervisor": return "supervisor";
    case "manager": return "manager";
    case "admin": return "admin";
    case "pic": return "auditee_pic";
    case "staff": return "staff_auditor";
    default: break;
  }
  if (user?.role === "Admin") return "manager";
  if (user?.role === "PIC") return "auditee_pic";
  return "staff_auditor";
}

export const CANONICAL_ROLE_LABELS: Record<CanonicalRole, string> = {
  staff_auditor: "Staff Internal Audit",
  supervisor: "Supervisor",
  manager: "Manager Audit",
  auditee_pic: "PIC Auditee",
  admin: "Admin Sistem",
};

export function isAdminSystem(user: Pick<User, "role" | "job_level" | "canonical_role"> | null | undefined): boolean {
  return canonicalRole(user) === "admin";
}

export function isManagerUser(user: Pick<User, "role" | "job_level" | "canonical_role"> | null | undefined): boolean {
  const role = canonicalRole(user);
  return role === "manager" || role === "admin";
}

export function isSupervisorUser(user: Pick<User, "role" | "job_level" | "canonical_role"> | null | undefined): boolean {
  return canonicalRole(user) === "supervisor";
}

/** Sidebar ringkas 8 menu hanya untuk Staff Internal Audit non-readonly. */
export function usesStaffSidebar(user: Pick<User, "role" | "job_level" | "canonical_role" | "access_mode">): boolean {
  return !isReadOnly(user) && canonicalRole(user) === "staff_auditor";
}

/** Akun audit yang boleh menangani konten audit (bukan Admin Sistem/PIC). */
export function canAuditContent(user: Pick<User, "role" | "job_level" | "canonical_role"> | null | undefined): boolean {
  const role = canonicalRole(user);
  return role === "staff_auditor" || role === "supervisor" || role === "manager" || role === "admin";
}
