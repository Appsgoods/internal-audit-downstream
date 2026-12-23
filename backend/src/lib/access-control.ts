// RBAC berjenjang di atas role lama (Admin/Auditor/PIC).
//
// CHECK(role) di D1 sengaja tidak diubah (rebuild tabel berisiko); level
// jabatan disimpan di users.job_level:
//   staff | supervisor | manager | admin | pic
// Admin bisa berperan Manager (default data lama) atau Admin Sistem murni.
// Supervisor/Staff hanya boleh bertindak sebagai Manager dengan delegasi aktif.

export const JOB_LEVELS = ["staff", "supervisor", "manager", "admin", "pic"] as const;
export type JobLevel = (typeof JOB_LEVELS)[number];

export type AccessActor = {
  id: string;
  nama?: string;
  role?: string;
  job_level?: string | null;
  canonical_role?: string | null;
  access_mode?: string | null;
  is_demo?: number;
};

export type DelegationRow = {
  id: string;
  delegator_id: string;
  delegate_id: string;
  scope: string;
  reason: string | null;
  starts_at: string;
  ends_at: string;
  is_active: number;
};

export function isJobLevel(value: unknown): value is JobLevel {
  return typeof value === "string" && (JOB_LEVELS as readonly string[]).includes(value);
}

/** Level efektif; fallback aman bila kolom belum terisi (data lama). */
export function jobLevel(user: AccessActor | null | undefined): JobLevel {
  const canonical = user?.canonical_role;
  if (canonical === "staff_auditor") return "staff";
  if (canonical === "auditee_pic") return "pic";
  if (canonical === "supervisor" || canonical === "manager" || canonical === "admin") return canonical;
  const stored = user?.job_level;
  if (isJobLevel(stored)) return stored;
  if (user?.role === "Admin") return "manager";
  if (user?.role === "PIC") return "pic";
  return "staff";
}

export const CANONICAL_ROLES = ["staff_auditor", "supervisor", "manager", "auditee_pic", "admin"] as const;
export type CanonicalRole = (typeof CANONICAL_ROLES)[number];

export function isCanonicalRole(value: unknown): value is CanonicalRole {
  return typeof value === "string" && (CANONICAL_ROLES as readonly string[]).includes(value);
}

/** Peran kanonis master-rilis; kolom baru didahulukan, fallback mapping lama. */
export function canonicalRole(user: AccessActor | null | undefined): CanonicalRole {
  if (isCanonicalRole(user?.canonical_role)) return user.canonical_role;
  switch (jobLevel(user)) {
    case "supervisor": return "supervisor";
    case "manager": return "manager";
    case "admin": return "admin";
    case "pic": return "auditee_pic";
    default: return "staff_auditor";
  }
}

/** Akun audit yang boleh menangani konten audit (bukan Admin Sistem/PIC). */
export function canAuditContent(user: AccessActor | null | undefined): boolean {
  if (!user) return false;
  const role = canonicalRole(user);
  return role === "staff_auditor" || role === "supervisor" || role === "manager";
}

/** Pesan 403 bila aktor tidak boleh menangani konten audit; null bila boleh. */
export function auditContentBlock(user: AccessActor | null | undefined): string | null {
  if (!user) return "Sesi tidak valid";
  if (canonicalRole(user) === "admin") return "Admin Sistem tidak dapat menangani konten audit, template, signer, atau TTD";
  if (canonicalRole(user) === "auditee_pic") return "PIC Auditee hanya dapat menangani action plan, progress, bukti, dan penerimaan";
  return null;
}

export function isManager(user: AccessActor | null | undefined): boolean {
  return canonicalRole(user) === "manager";
}

export function isAdminSystem(user: AccessActor | null | undefined): boolean {
  return canonicalRole(user) === "admin";
}

export function isSupervisor(user: AccessActor | null | undefined): boolean {
  return canonicalRole(user) === "supervisor";
}

export function isPic(user: AccessActor | null | undefined): boolean {
  return jobLevel(user) === "pic" || user?.role === "PIC";
}

export function delegationScopeMatches(scope: string, needed = "final_approval"): boolean {
  const parts = scope.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.includes("all") || parts.includes("final_approval")) return true;
  return parts.includes(needed);
}

/** Delegasi aktif milik pengguna (sebagai penerima delegasi) pada waktu tertentu. */
export async function findActiveDelegation(
  db: D1Database,
  delegateId: string,
  opts: { delegationId?: string; scope?: string; at?: string } = {}
): Promise<DelegationRow | null> {
  const at = opts.at ?? new Date().toISOString();
  const scope = opts.scope ?? "final_approval";
  const rows = await db.prepare(
    `SELECT * FROM delegations
     WHERE delegate_id = ? AND is_active = 1 AND starts_at <= ? AND ends_at >= ?
       ${opts.delegationId ? "AND id = ?" : ""}
     ORDER BY created_at DESC LIMIT 20`
  ).bind(delegateId, at, at, ...(opts.delegationId ? [opts.delegationId] : [])).all<DelegationRow>();
  for (const row of rows.results ?? []) {
    if (delegationScopeMatches(row.scope, scope)) return row;
  }
  return null;
}

export type ActingResult =
  | { ok: true; actingAs: string | null; delegation: DelegationRow | null }
  | { ok: false; message: string };

/**
 * Validasi permintaan bertindak atas nama Manager.
 * - Manager: sah tanpa delegasi (acting_as diabaikan bila sama).
 * - Selain Manager: wajib acting_as='manager' + delegasi aktif.
 */
export async function resolveActing(
  db: D1Database,
  user: AccessActor,
  actingAsInput: unknown,
  delegationIdInput: unknown
): Promise<ActingResult> {
  const actingAs = typeof actingAsInput === "string" ? actingAsInput.trim() : "";
  const delegationId = typeof delegationIdInput === "string" ? delegationIdInput.trim() : "";
  if (!actingAs) {
    if (isManager(user)) return { ok: true, actingAs: null, delegation: null };
    return { ok: true, actingAs: null, delegation: null };
  }
  if (actingAs !== "manager") return { ok: false, message: "Acting hanya didukung untuk peran Manager" };
  if (isManager(user)) return { ok: true, actingAs: null, delegation: null };
  if (!delegationId) return { ok: false, message: "Delegasi aktif wajib dipilih untuk bertindak sebagai Manager" };
  const delegation = await findActiveDelegation(db, user.id, { delegationId, scope: "final_approval" });
  if (!delegation) return { ok: false, message: "Delegasi tidak aktif, di luar periode, atau bukan milik Anda" };
  const delegator = await db.prepare("SELECT id, job_level FROM users WHERE id = ?")
    .bind(delegation.delegator_id).first<{ id: string; job_level: string | null }>();
  if (!delegator || delegator.job_level !== "manager") {
    return { ok: false, message: "Pemberi delegasi bukan Manager aktif" };
  }
  return { ok: true, actingAs: "manager", delegation };
}
