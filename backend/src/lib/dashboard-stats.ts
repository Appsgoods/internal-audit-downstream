import { getJakartaDateParts } from "./cutoff";

// Ringkasan dashboard pra-hitung per dunia data (asli/demo). Satu baris per
// scope, diperbarui pada batch mutasi yang sama agar dashboard cukup membaca
// satu baris (ditambah Cache API) alih-alih memindai seluruh temuan/plan.

export type DashboardStatsRow = {
  scope: string;
  total_findings: number;
  open_findings: number;
  in_progress_findings: number;
  waiting_verification: number;
  need_revision: number;
  closed_findings: number;
  overdue_plans: number;
  waiting_plans: number;
  prioritas_tinggi: number;
  prioritas_sedang: number;
  prioritas_rendah: number;
  last_updated: string;
};

export function dashboardScope(demo: 0 | 1): string {
  return `global:${demo}`;
}

function jakartaToday(): string {
  const { year, month, day } = getJakartaDateParts(new Date());
  return `${year}-${String(month).padStart(2, "0")}-${day}`;
}

/**
 * Statement upsert ringkasan dashboard untuk satu dunia data. Semua nilai
 * yang diinterpolasi adalah konstanta internal (0/1, tanggal, timestamp),
 * bukan input pengguna. Sertakan statement ini pada `DB.batch()` mutasi.
 */
export function dashboardStatsStatement(db: D1Database, demo: 0 | 1): D1PreparedStatement {
  const scope = dashboardScope(demo);
  const today = jakartaToday();
  const now = new Date().toISOString();
  return db.prepare(`WITH f AS (
      SELECT * FROM findings WHERE archived_at IS NULL AND is_demo = ${demo}
    ), p AS (
      SELECT ap.* FROM action_plans ap JOIN f ON f.id = ap.finding_id WHERE ap.archived_at IS NULL
    )
    INSERT INTO dashboard_stats (
      scope, total_findings, open_findings, in_progress_findings, waiting_verification,
      need_revision, closed_findings, overdue_plans, waiting_plans,
      prioritas_tinggi, prioritas_sedang, prioritas_rendah, last_updated)
    SELECT '${scope}',
      (SELECT COUNT(*) FROM f),
      (SELECT COUNT(*) FROM f WHERE status != 'Closed'),
      (SELECT COUNT(*) FROM f WHERE status = 'In Progress'),
      (SELECT COUNT(*) FROM f WHERE status = 'Menunggu Verifikasi'),
      (SELECT COUNT(*) FROM f WHERE status = 'Perlu Perbaikan'),
      (SELECT COUNT(*) FROM f WHERE status = 'Closed'),
      (SELECT COUNT(*) FROM p WHERE status != 'Terverifikasi' AND target_tanggal < '${today}'
        AND finding_id IN (SELECT id FROM f WHERE status IN ('Open', 'In Progress'))),
      (SELECT COUNT(*) FROM p WHERE status = 'Selesai'),
      (SELECT COUNT(*) FROM f WHERE prioritas = 'Tinggi'),
      (SELECT COUNT(*) FROM f WHERE prioritas = 'Sedang'),
      (SELECT COUNT(*) FROM f WHERE prioritas = 'Rendah'),
      '${now}'
    ON CONFLICT(scope) DO UPDATE SET
      total_findings = excluded.total_findings,
      open_findings = excluded.open_findings,
      in_progress_findings = excluded.in_progress_findings,
      waiting_verification = excluded.waiting_verification,
      need_revision = excluded.need_revision,
      closed_findings = excluded.closed_findings,
      overdue_plans = excluded.overdue_plans,
      waiting_plans = excluded.waiting_plans,
      prioritas_tinggi = excluded.prioritas_tinggi,
      prioritas_sedang = excluded.prioritas_sedang,
      prioritas_rendah = excluded.prioritas_rendah,
      last_updated = excluded.last_updated`);
}

/** Rekonsiliasi kedua scope (asli & demo) — dipakai cron harian. */
export async function recomputeDashboardStats(db: D1Database): Promise<void> {
  await db.batch([dashboardStatsStatement(db, 0), dashboardStatsStatement(db, 1)]);
}
