// Hapus permanen khusus Admin Sistem ("akun dewa"). Berbeda dari arsip lunak:
// baris dan seluruh turunannya benar-benar dihapus, termasuk objek R2 terkait.
// Audit log pemanggil tetap ditulis oleh route setelah operasi ini.

async function deleteR2Objects(bucket: R2Bucket, keys: Array<string | null | undefined>) {
  for (const key of [...new Set(keys.filter((k): k is string => Boolean(k)))]) {
    await bucket.delete(key).catch((error) => console.error("R2 delete failed:", key, error));
  }
}

async function collectSignatureImageKeys(db: D1Database, entityIds: string[]): Promise<string[]> {
  if (!entityIds.length) return [];
  const placeholders = entityIds.map(() => "?").join(",");
  const rows = await db.prepare(
    `SELECT signature_key FROM document_signatures WHERE entity_id IN (${placeholders}) AND signature_key IS NOT NULL`
  ).bind(...entityIds).all<{ signature_key: string }>();
  return (rows.results ?? []).map((r) => r.signature_key);
}

async function collectReportPhotoKeys(db: D1Database, reportIds: string[]): Promise<string[]> {
  if (!reportIds.length) return [];
  const placeholders = reportIds.map(() => "?").join(",");
  const rows = await db.prepare(
    `SELECT findings_json FROM audit_reports WHERE id IN (${placeholders})`
  ).bind(...reportIds).all<{ findings_json: string }>();
  const keys: string[] = [];
  for (const row of rows.results ?? []) {
    try {
      const parsed = JSON.parse(row.findings_json) as Array<{ foto?: unknown }>;
      for (const finding of parsed) {
        for (const key of Array.isArray(finding.foto) ? finding.foto : []) {
          if (typeof key === "string" && key) keys.push(`report-photos/${key}`);
        }
      }
    } catch { /* report lama tanpa JSON valid */ }
  }
  return keys;
}

export type PermanentDeleteResult = {
  deleted: Record<string, number>;
  r2Deleted: number;
};

export async function deleteFindingPermanent(
  db: D1Database,
  bucket: R2Bucket,
  findingId: string
): Promise<PermanentDeleteResult | null> {
  const finding = await db.prepare("SELECT id FROM findings WHERE id = ?").bind(findingId).first();
  if (!finding) return null;
  const plans = "(SELECT id FROM action_plans WHERE finding_id = ?)";
  const [evidence, versions, sigImages, counts] = await Promise.all([
    db.prepare(`SELECT r2_key FROM evidence_files WHERE finding_id = ? OR action_plan_id IN ${plans}`).bind(findingId, findingId).all<{ r2_key: string }>(),
    db.prepare("SELECT snapshot_r2_key FROM finding_versions WHERE finding_id = ? AND snapshot_r2_key IS NOT NULL").bind(findingId).all<{ snapshot_r2_key: string }>(),
    collectSignatureImageKeys(db, [findingId]),
    db.prepare(`SELECT (SELECT COUNT(*) FROM action_plans WHERE finding_id = ?1) AS plans,
      (SELECT COUNT(*) FROM evidence_files WHERE finding_id = ?1) AS evidence,
      (SELECT COUNT(*) FROM comments WHERE finding_id = ?1) AS comments`).bind(findingId).first<any>(),
  ]);
  const r2Keys = [
    ...(evidence.results ?? []).map((r) => r.r2_key),
    ...(versions.results ?? []).map((r) => r.snapshot_r2_key),
    ...sigImages,
  ];
  await deleteR2Objects(bucket, r2Keys);

  await db.batch([
    db.prepare(`DELETE FROM notifications WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM audit_report_followups WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM document_signatures WHERE entity_id = ?1 OR entity_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM comments WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM finding_versions WHERE finding_id = ?1`).bind(findingId),
    db.prepare(`DELETE FROM finding_activities WHERE finding_id = ?1`).bind(findingId),
    db.prepare(`DELETE FROM monthly_cutoff_items WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM action_plan_updates WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM action_plan_activities WHERE action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM evidence_files WHERE finding_id = ?1 OR action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?1)`).bind(findingId),
    db.prepare(`DELETE FROM action_plans WHERE finding_id = ?1`).bind(findingId),
    db.prepare(`DELETE FROM findings WHERE id = ?1`).bind(findingId),
  ]);
  return {
    deleted: { finding: 1, action_plans: counts?.plans ?? 0, evidence: counts?.evidence ?? 0, comments: counts?.comments ?? 0 },
    r2Deleted: r2Keys.length,
  };
}

export async function deleteReportPermanent(
  db: D1Database,
  bucket: R2Bucket,
  reportId: string
): Promise<PermanentDeleteResult | null> {
  const report = await db.prepare("SELECT id FROM audit_reports WHERE id = ?").bind(reportId).first();
  if (!report) return null;
  const [sigImages, photoKeys, versionRows, counts] = await Promise.all([
    collectSignatureImageKeys(db, [reportId]),
    collectReportPhotoKeys(db, [reportId]),
    db.prepare("SELECT content_key FROM report_versions WHERE report_id = ?").bind(reportId).all<{ content_key: string }>(),
    db.prepare(`SELECT (SELECT COUNT(*) FROM report_sections WHERE report_id = ?1) AS sections,
      (SELECT COUNT(*) FROM report_review_notes WHERE report_id = ?1) AS notes,
      (SELECT COUNT(*) FROM audit_report_followups WHERE report_id = ?1) AS followups`).bind(reportId).first<any>(),
  ]);
  // Jangan hapus foto yang masih dipakai laporan lain.
  const unusedPhotoKeys: string[] = [];
  for (const key of photoKeys) {
    const raw = key.replace(/^report-photos\//, "");
    const stillUsed = await db.prepare(
      "SELECT 1 FROM audit_reports WHERE id != ? AND findings_json LIKE ? LIMIT 1"
    ).bind(reportId, `%${raw}%`).first();
    if (!stillUsed) unusedPhotoKeys.push(key);
  }
  await deleteR2Objects(bucket, [...sigImages, ...unusedPhotoKeys, ...(versionRows.results ?? []).map((r) => r.content_key)]);
  await db.batch([
    db.prepare("UPDATE audit_reports SET parent_id = NULL WHERE parent_id = ?1").bind(reportId),
    db.prepare("DELETE FROM report_sections WHERE report_id = ?1").bind(reportId),
    db.prepare("DELETE FROM report_review_notes WHERE report_id = ?1").bind(reportId),
    db.prepare("DELETE FROM report_narrative_tables WHERE report_id = ?1").bind(reportId),
    db.prepare("DELETE FROM audit_report_followups WHERE report_id = ?1").bind(reportId),
    db.prepare("DELETE FROM document_signatures WHERE entity_id = ?1").bind(reportId),
    db.prepare("DELETE FROM report_versions WHERE report_id = ?1").bind(reportId),
    db.prepare("DELETE FROM audit_reports WHERE id = ?1").bind(reportId),
  ]);
  return {
    deleted: { report: 1, sections: counts?.sections ?? 0, review_notes: counts?.notes ?? 0, followups: counts?.followups ?? 0 },
    r2Deleted: sigImages.length + unusedPhotoKeys.length,
  };
}

export async function deleteDocumentPermanent(
  db: D1Database,
  bucket: R2Bucket,
  documentId: string
): Promise<PermanentDeleteResult | null> {
  const doc = await db.prepare("SELECT id FROM audit_documents WHERE id = ?").bind(documentId).first();
  if (!doc) return null;
  const sigImages = await collectSignatureImageKeys(db, [documentId]);
  await deleteR2Objects(bucket, sigImages);
  await db.batch([
    db.prepare("DELETE FROM document_signatures WHERE entity_id = ?1").bind(documentId),
    db.prepare("DELETE FROM audit_documents WHERE id = ?1").bind(documentId),
  ]);
  return { deleted: { audit_document: 1 }, r2Deleted: sigImages.length };
}

export async function deleteAssignmentPermanent(
  db: D1Database,
  assignmentId: string
): Promise<PermanentDeleteResult | null> {
  const assignment = await db.prepare("SELECT id FROM audit_assignments WHERE id = ?").bind(assignmentId).first();
  if (!assignment) return null;
  const counts = await db.prepare(`SELECT
    (SELECT COUNT(*) FROM findings WHERE assignment_id = ?1) AS findings,
    (SELECT COUNT(*) FROM audit_programs WHERE assignment_id = ?1) AS programs`).bind(assignmentId).first<any>();
  await db.batch([
    db.prepare("UPDATE findings SET assignment_id = NULL WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("UPDATE audit_documents SET assignment_id = NULL WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("UPDATE audit_reports SET assignment_id = NULL WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("UPDATE signature_documents SET assignment_id = NULL WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("DELETE FROM document_signatures WHERE entity_id = ?1").bind(assignmentId),
    db.prepare("DELETE FROM assignment_custom_fields WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("DELETE FROM audit_checklist_items WHERE program_id IN (SELECT id FROM audit_programs WHERE assignment_id = ?1)").bind(assignmentId),
    db.prepare("DELETE FROM audit_programs WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("DELETE FROM audit_assignment_auditors WHERE assignment_id = ?1").bind(assignmentId),
    db.prepare("DELETE FROM audit_assignments WHERE id = ?1").bind(assignmentId),
  ]);
  return { deleted: { assignment: 1, programs: counts?.programs ?? 0, findings_unlinked: counts?.findings ?? 0 }, r2Deleted: 0 };
}

export async function deleteSignatureDocumentPermanent(
  db: D1Database,
  bucket: R2Bucket,
  documentId: string
): Promise<PermanentDeleteResult | null> {
  const doc = await db.prepare("SELECT id FROM signature_documents WHERE id = ?").bind(documentId).first();
  if (!doc) return null;
  const snapshots = await db.prepare(
    "SELECT signature_key FROM signature_signers WHERE document_id = ? AND signature_key IS NOT NULL"
  ).bind(documentId).all<{ signature_key: string }>();
  const sigImages = await collectSignatureImageKeys(db, [documentId]);
  const r2Keys = [...(snapshots.results ?? []).map((r) => r.signature_key), ...sigImages];
  await deleteR2Objects(bucket, r2Keys);
  await db.batch([
    db.prepare("UPDATE signature_documents SET parent_id = NULL WHERE parent_id = ?1").bind(documentId),
    db.prepare("DELETE FROM signature_events WHERE document_id = ?1").bind(documentId),
    db.prepare("DELETE FROM signature_signers WHERE document_id = ?1").bind(documentId),
    db.prepare("DELETE FROM document_signatures WHERE entity_id = ?1").bind(documentId),
    db.prepare("DELETE FROM signature_documents WHERE id = ?1").bind(documentId),
  ]);
  return { deleted: { signature_document: 1 }, r2Deleted: r2Keys.length };
}

export async function deleteAnalyticsImportPermanent(db: D1Database, importId: string): Promise<PermanentDeleteResult | null> {
  const row = await db.prepare("SELECT id FROM analytics_imports WHERE id = ?").bind(importId).first();
  if (!row) return null;
  await db.prepare("DELETE FROM analytics_imports WHERE id = ?").bind(importId).run();
  return { deleted: { analytics_import: 1 }, r2Deleted: 0 };
}
