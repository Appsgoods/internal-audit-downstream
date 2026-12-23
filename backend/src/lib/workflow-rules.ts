// Aturan alur kerja temuan yang bisa diatur Super Admin. Default menjaga
// perilaku lama: Auditor boleh memverifikasi, tetapi hanya Admin yang
// boleh menutup manual dan membuka kembali temuan.

export type WorkflowRules = {
  auditor_can_verify: boolean;
  auditor_can_close: boolean;
  auditor_can_reopen: boolean;
  allow_supervisor_acting_final_approval: boolean;
  block_self_approval_if_edited: boolean;
};

export const WORKFLOW_DEFAULTS: WorkflowRules = {
  auditor_can_verify: true,
  auditor_can_close: false,
  auditor_can_reopen: false,
  allow_supervisor_acting_final_approval: false,
  block_self_approval_if_edited: false,
};

export function sanitizeWorkflowRules(input: unknown): WorkflowRules {
  const out = { ...WORKFLOW_DEFAULTS };
  if (!input || typeof input !== "object") return out;
  const body = input as Record<string, unknown>;
  for (const key of Object.keys(out) as Array<keyof WorkflowRules>) {
    if (typeof body[key] === "boolean") out[key] = body[key] as boolean;
  }
  return out;
}

export async function getWorkflowRules(db: D1Database): Promise<WorkflowRules> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'workflow_rules'")
    .first<{ value: string }>();
  if (!row) return { ...WORKFLOW_DEFAULTS };
  try {
    return sanitizeWorkflowRules(JSON.parse(row.value));
  } catch {
    return { ...WORKFLOW_DEFAULTS };
  }
}

export async function saveWorkflowRules(db: D1Database, rules: WorkflowRules, updatedBy: string): Promise<void> {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('workflow_rules', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(rules), updatedBy, new Date().toISOString()).run();
}
