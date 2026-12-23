// Preferensi UI per pengguna (bukan global): seksi dashboard yang disembunyikan,
// mode ringkas, state sidebar, filter lanjutan, dan accordion sidebar.

export const DASHBOARD_SECTION_IDS = [
  "kpi",
  "overdue",
  "signature_turn",
  "discussion",
  "cutoff",
  "analysis",
  "banner",
  "worklist",
] as const;
export type DashboardSectionId = (typeof DASHBOARD_SECTION_IDS)[number];

export const SIDEBAR_GROUP_IDS = [
  "mulai",
  "perencanaan",
  "pelaksanaan",
  "pelaporan",
  "tindak_lanjut",
  "administrasi",
] as const;

export type UserPreferences = {
  hidden_sections: string[];
  hidden_columns: string[];
  compact_mode: boolean;
  collapsed_sidebar: boolean;
  default_view_findings: string | null;
  show_advanced_filters: boolean;
  sidebar_accordion_state: Record<string, boolean>;
};

export const PREFERENCE_DEFAULTS: UserPreferences = {
  hidden_sections: [],
  hidden_columns: [],
  compact_mode: false,
  collapsed_sidebar: false,
  default_view_findings: null,
  show_advanced_filters: false,
  sidebar_accordion_state: {},
};

function parseJson(value: string | null | undefined, fallback: unknown): unknown {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function toStringArray(input: unknown, allowed?: readonly string[], max = 50): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const item of input) {
    if (typeof item !== "string") continue;
    const value = item.trim().slice(0, 80);
    if (!value) continue;
    if (allowed && !allowed.includes(value)) continue;
    if (out.includes(value)) continue;
    out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

export function sanitizePreferences(input: unknown): Partial<UserPreferences> {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const out: Partial<UserPreferences> = {};
  if (body.hidden_sections !== undefined) {
    out.hidden_sections = toStringArray(body.hidden_sections, DASHBOARD_SECTION_IDS, DASHBOARD_SECTION_IDS.length);
  }
  if (body.hidden_columns_json !== undefined || body.hidden_columns !== undefined) {
    out.hidden_columns = toStringArray(body.hidden_columns_json ?? body.hidden_columns, undefined, 100);
  }
  if (body.compact_mode !== undefined) out.compact_mode = body.compact_mode === true || body.compact_mode === 1;
  if (body.collapsed_sidebar !== undefined) out.collapsed_sidebar = body.collapsed_sidebar === true || body.collapsed_sidebar === 1;
  if (body.default_view_findings !== undefined) {
    const value = typeof body.default_view_findings === "string" ? body.default_view_findings.trim().slice(0, 80) : "";
    out.default_view_findings = value || null;
  }
  if (body.show_advanced_filters !== undefined) {
    out.show_advanced_filters = body.show_advanced_filters === true || body.show_advanced_filters === 1;
  }
  if (body.sidebar_accordion_state !== undefined) {
    const state: Record<string, boolean> = {};
    if (body.sidebar_accordion_state && typeof body.sidebar_accordion_state === "object") {
      for (const [key, value] of Object.entries(body.sidebar_accordion_state as Record<string, unknown>)) {
        if (!(SIDEBAR_GROUP_IDS as readonly string[]).includes(key)) continue;
        state[key] = value === true || value === 1;
      }
    }
    out.sidebar_accordion_state = state;
  }
  return out;
}

export function rowToPreferences(row: {
  hidden_sections?: string | null;
  hidden_columns_json?: string | null;
  compact_mode?: number | null;
  collapsed_sidebar?: number | null;
  default_view_findings?: string | null;
  show_advanced_filters?: number | null;
  sidebar_accordion_state?: string | null;
} | null | undefined): UserPreferences {
  if (!row) return { ...PREFERENCE_DEFAULTS };
  const accordionRaw = parseJson(row.sidebar_accordion_state, {}) as Record<string, unknown>;
  const accordion: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(accordionRaw ?? {})) {
    if ((SIDEBAR_GROUP_IDS as readonly string[]).includes(key)) accordion[key] = value === true;
  }
  return {
    hidden_sections: toStringArray(parseJson(row.hidden_sections, []), DASHBOARD_SECTION_IDS, DASHBOARD_SECTION_IDS.length),
    hidden_columns: toStringArray(parseJson(row.hidden_columns_json, [])),
    compact_mode: row.compact_mode === 1,
    collapsed_sidebar: row.collapsed_sidebar === 1,
    default_view_findings: row.default_view_findings || null,
    show_advanced_filters: row.show_advanced_filters === 1,
    sidebar_accordion_state: accordion,
  };
}

export async function getUserPreferences(db: D1Database, userId: string): Promise<UserPreferences> {
  const row = await db.prepare("SELECT * FROM user_preferences WHERE user_id = ?").bind(userId).first<any>();
  return rowToPreferences(row);
}

export async function saveUserPreferences(
  db: D1Database,
  userId: string,
  patch: Partial<UserPreferences>
): Promise<UserPreferences> {
  const current = await getUserPreferences(db, userId);
  const next: UserPreferences = { ...current, ...patch };
  await db.prepare(
    `INSERT INTO user_preferences
      (user_id, hidden_sections, compact_mode, collapsed_sidebar, default_view_findings,
       show_advanced_filters, sidebar_accordion_state, hidden_columns_json, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       hidden_sections = excluded.hidden_sections,
       compact_mode = excluded.compact_mode,
       collapsed_sidebar = excluded.collapsed_sidebar,
       default_view_findings = excluded.default_view_findings,
       show_advanced_filters = excluded.show_advanced_filters,
       sidebar_accordion_state = excluded.sidebar_accordion_state,
       hidden_columns_json = excluded.hidden_columns_json,
       updated_at = excluded.updated_at`
  ).bind(
    userId,
    JSON.stringify(next.hidden_sections),
    next.compact_mode ? 1 : 0,
    next.collapsed_sidebar ? 1 : 0,
    next.default_view_findings,
    next.show_advanced_filters ? 1 : 0,
    JSON.stringify(next.sidebar_accordion_state),
    JSON.stringify(next.hidden_columns),
    new Date().toISOString()
  ).run();
  return next;
}
