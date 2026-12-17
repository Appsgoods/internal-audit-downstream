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
