// Snapshot versi laporan: metadata di D1, konten A4 di R2.

export const A4_SECTION_KEY = "a4_content";

export async function sha256Text(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function createVersionSnapshot(
  db: D1Database,
  bucket: R2Bucket,
  report: { id: string; findings_json?: string | null },
  user: { id: string },
  label: string,
  reason: string
): Promise<{ id: string; version_no: number }> {
  const section = await db.prepare(
    "SELECT content_json FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(report.id, A4_SECTION_KEY).first<{ content_json: string }>();
  const content = section?.content_json || "{}";
  const next = await db.prepare(
    "SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM report_versions WHERE report_id = ?"
  ).bind(report.id).first<{ next: number }>();
  const versionNo = next?.next ?? 1;
  const id = crypto.randomUUID();
  const contentKey = `report-versions/${report.id}/${id}.json`;
  await bucket.put(contentKey, content, { httpMetadata: { contentType: "application/json" } });
  await db.prepare(
    `INSERT INTO report_versions (id, report_id, version_no, label, reason, content_key, content_hash, findings_snapshot, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, report.id, versionNo, label || null, reason || null, contentKey,
    await sha256Text(content), report.findings_json ?? null, user.id, new Date().toISOString()
  ).run();
  return { id, version_no: versionNo };
}
