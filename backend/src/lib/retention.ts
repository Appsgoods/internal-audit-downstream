// Retensi hemat free-tier: baris yang sudah tidak dibutuhkan dipangkas dari
// D1 secara bertahap oleh cron, dan log audit lama diarsipkan ke R2 (JSONL)
// sebelum dihapus agar jejak audit tidak hilang.

const DAY_MS = 86400000;

/** Hapus percobaan login lama (termasuk baris lama tanpa updated_at). */
export async function pruneLoginAttempts(
  db: D1Database,
  opts: { retentionDays?: number } = {}
): Promise<number> {
  const retentionDays = opts.retentionDays ?? 7;
  const cutoff = new Date(Date.now() - retentionDays * DAY_MS).toISOString();
  const result = await db.prepare(
    `DELETE FROM login_attempts_v2
     WHERE (updated_at IS NOT NULL AND updated_at < ?)
        OR (updated_at IS NULL AND (locked_until IS NULL OR locked_until < ?))`
  ).bind(cutoff, cutoff).run();
  return result.meta?.changes ?? 0;
}

/**
 * Arsipkan log audit lebih lama dari batas retensi ke R2 sebagai JSONL, lalu
 * hapus baris yang sudah terarsipkan dari D1. Dibatasi `batchSize` per
 * pemanggilan agar cron tidak memindai/menulis banyak sekaligus.
 */
export async function archiveAuditLogs(
  db: D1Database,
  bucket: R2Bucket,
  opts: { retentionDays?: number; batchSize?: number } = {}
): Promise<{ archived: number; key?: string }> {
  const retentionDays = opts.retentionDays ?? 180;
  const batchSize = Math.min(500, Math.max(1, opts.batchSize ?? 200));
  const cutoff = new Date(Date.now() - retentionDays * DAY_MS).toISOString();
  const rows = await db.prepare(
    "SELECT * FROM audit_logs WHERE created_at < ? ORDER BY created_at ASC LIMIT ?"
  ).bind(cutoff, batchSize).all<Record<string, unknown>>();
  const items = rows.results ?? [];
  if (!items.length) return { archived: 0 };

  const key = `audit-logs-archive/${cutoff.slice(0, 10)}/${crypto.randomUUID()}.jsonl`;
  const body = items.map((item) => JSON.stringify(item)).join("\n");
  await bucket.put(key, body, { httpMetadata: { contentType: "application/x-ndjson" } });
  // Batch atomic: baris yang sudah diarsipkan terhapus semua atau tidak sama sekali.
  await db.batch(items.map((item) => db.prepare("DELETE FROM audit_logs WHERE id = ?").bind(item.id)));
  return { archived: items.length, key };
}
