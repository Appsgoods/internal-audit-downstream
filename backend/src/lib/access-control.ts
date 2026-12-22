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
  const stored = user?.job_level;
  if (isJobLevel(stored)) return stored;
  if (user?.role === "Admin") return "manager";
  if (user?.role === "PIC") return "pic";
  return "staff";
}

export function isManager(user: AccessActor | null | undefined): boolean {
  return jobLevel(user) === "manager";
}

export function isAdminSystem(user: AccessActor | null | undefined): boolean {
  return jobLevel(user) === "admin";
}

export function isSupervisor(user: AccessActor | null | undefined): boolean {
  return jobLevel(user) === "supervisor";
}

export function isPic(user: AccessActor | null | undefined): boolean {
  return jobLevel(user) === "pic" || user?.role === "PIC";
}

export function delegationScopeMatches(scope: string, needed = "final_approval"): boolean {
  return scope === "all" || scope === needed || scope.split(",").map((s) => s.trim()).includes(needed);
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
