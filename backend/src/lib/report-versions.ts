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
  reason: string,
  contentOverride?: string
): Promise<{ id: string; version_no: number }> {
  const section = await db.prepare(
    "SELECT content_json FROM report_sections WHERE report_id = ? AND section_key = ?"
  ).bind(report.id, A4_SECTION_KEY).first<{ content_json: string }>();
  const content = contentOverride && contentOverride.length <= 2 * 1024 * 1024 ? contentOverride : section?.content_json || "{}";
  const next = await db.prepare(
    "SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM report_versions WHERE report_id = ?"
  ).bind(report.id).first<{ next: number }>();
  const versionNo = next?.next ?? 1;
  const id = crypto.randomUUID();
  let findingsSnapshot: string | null = null;
  try {
    const draftRows = await db.prepare(
      "SELECT finding_key, title, risk_level, kategori, cause, impact, recommendation, management_response, action_plan, pic_user_id, pic_name, target_date, finding_id FROM report_finding_drafts WHERE report_id = ? ORDER BY sort_order ASC, created_at ASC"
    ).bind(report.id).all();
    findingsSnapshot = JSON.stringify(draftRows.results ?? []);
  } catch { findingsSnapshot = null; }
  const contentKey = `report-versions/${report.id}/${id}.json`;
  await bucket.put(contentKey, content, { httpMetadata: { contentType: "application/json" } });
  await db.prepare(
    `INSERT INTO report_versions (id, report_id, version_no, label, reason, content_key, content_hash, findings_snapshot, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, report.id, versionNo, label || null, reason || null, contentKey,
    await sha256Text(content), findingsSnapshot, user.id, new Date().toISOString()
  ).run();
  return { id, version_no: versionNo };
}
