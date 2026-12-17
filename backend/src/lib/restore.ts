import { writeLog } from "./audit";

// Restore backup JSON (dari Admin → Unduh Backup). Sengaja konservatif:
// tabel users TIDAK pernah ditimpa (backup memang tidak memuat hash
// password), token reset & login_attempts tidak ikut, dan baris yang
// referensi penggunanya tidak ada di database tujuan dilewati + dihitung —
// bukan menggagalkan seluruh restore. Objek bukti di R2 tidak ada di JSON:
// restore metadata paling aman dilakukan pada deployment yang sama.

const DELETE_ORDER = [
  "notifications",
  "comments",
  "finding_versions",
  "finding_activities",
  "monthly_cutoff_items",
  "monthly_cutoffs",
  "action_plan_activities",
  "evidence_files",
  "audit_report_followups",
  "action_plans",
  "audit_checklist_items",
  "audit_programs",
  "audit_documents",
  "signature_events",
  "signature_signers",
  "signature_documents",
  "audit_reports",
  "findings",
  "audit_assignment_auditors",
  "audit_assignments",
  "audit_pkpt",
  "audit_universe",
  "audit_templates",
  "analytics_imports",
  "master_items",
  "master_pt",
  "saved_views",
  "user_presence",
  "audit_logs",
  "app_settings",
] as const;

const INSERT_ORDER = [
  "app_settings",
  "master_pt",
  "master_items",
  "audit_templates",
  "audit_universe",
  "audit_pkpt",
  "audit_assignments",
  "audit_reports",
  "audit_programs",
  "audit_checklist_items",
  "analytics_imports",
  "audit_documents",
  "signature_documents",
  "signature_signers",
  "signature_events",
  "findings",
  "audit_assignment_auditors",
  "action_plans",
  "audit_report_followups",
  "comments",
  "evidence_files",
  "notifications",
  "action_plan_activities",
  "finding_activities",
  "finding_versions",
  "monthly_cutoffs",
  "monthly_cutoff_items",
  "saved_views",
  "audit_logs",
  "user_presence",
] as const;

const USER_REF_COLUMNS: Record<string, string[]> = {
  findings: ["created_by", "verified_by", "closed_by"],
  action_plans: ["pic_id", "verified_by"],
  comments: ["user_id"],
  evidence_files: ["uploaded_by"],
  notifications: ["user_id"],
  action_plan_activities: ["actor_user_id"],
  finding_activities: ["actor_user_id"],
  audit_templates: ["created_by"],
  audit_universe: ["created_by"],
  audit_pkpt: ["created_by"],
  audit_assignments: ["auditor_id", "created_by"],
  audit_assignment_auditors: ["user_id"],
  analytics_imports: ["created_by"],
  audit_documents: ["created_by"],
  audit_reports: ["created_by"],
  signature_documents: ["created_by"],
  signature_signers: ["user_id"],
  signature_events: ["user_id"],
  audit_programs: ["created_by"],
  audit_checklist_items: ["done_by"],
  saved_views: ["user_id"],
  user_presence: ["user_id"],
};

type Actor = { id: string; nama: string; role: string };

async function tableColumns(db: D1Database, table: string): Promise<string[]> {
  const rows = await db.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
  return (rows.results ?? []).map((r) => r.name);
}

export async function restoreBackup(
  db: D1Database,
  bucket: R2Bucket,
  snapshot: unknown,
  actor: Actor
): Promise<{ restored: Record<string, number>; skipped: number; errors: string[] }> {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error("Berkas backup tidak valid");
  }
  const data = (snapshot as Record<string, unknown>).data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Format backup tidak dikenal (field data hilang)");
  }
  const tables = data as Record<string, unknown>;

  const userRows = await db.prepare("SELECT id FROM users").all<{ id: string }>();
  const userIds = new Set((userRows.results ?? []).map((r) => r.id));

  // Kosongkan tabel operasional (urutan anak → induk; users tidak disentuh).
  // signature_documents merujuk dirinya sendiri lewat parent_id (versi baru →
  // versi lama), jadi tautannya dilepas dulu agar DELETE tidak melanggar FK.
  await db.prepare("UPDATE signature_documents SET parent_id = NULL").run();
  await db.prepare("UPDATE audit_reports SET parent_id = NULL").run();
  for (const table of DELETE_ORDER) {
    try {
      await db.prepare(`DELETE FROM ${table}`).run();
    } catch (error) {
      throw new Error(`Gagal mengosongkan tabel ${table}: ${error instanceof Error ? error.message : "kesalahan database"}`);
    }
  }

  const restored: Record<string, number> = {};
  let skipped = 0;
  const errors: string[] = [];

  for (const table of INSERT_ORDER) {
    const rawRows = tables[table];
    if (!Array.isArray(rawRows)) continue;
    const columns = await tableColumns(db, table);
    if (!columns.length) continue;
    const refCols = USER_REF_COLUMNS[table] ?? [];
    const validRows: Record<string, unknown>[] = [];
    for (const raw of rawRows) {
      if (!raw || typeof raw !== "object") {
        skipped++;
        continue;
      }
      const row = raw as Record<string, unknown>;
      const badRef = refCols.some((col) => {
        const value = row[col];
        return value !== null && value !== undefined && !userIds.has(String(value));
      });
      if (badRef) {
        skipped++;
        continue;
      }
      // Metadata bukti hanya dipulihkan bila objek R2-nya benar-benar ada di
      // deployment ini; tanpa ini daftar bukti menunjuk berkas yang hilang.
      if (table === "evidence_files") {
        const r2Key = String(row.r2_key || "");
        const exists = r2Key ? await bucket.head(r2Key).catch(() => null) : null;
        if (!exists) {
          skipped++;
          continue;
        }
      }
      validRows.push(row);
    }
    // Self-reference (parent_id) dipasang kembali setelah semua baris masuk,
    // karena urutan baris backup tidak menjamin induk lebih dulu.
    const pendingParents: Array<[string, string]> = [];
    if (table === "signature_documents" || table === "audit_reports") {
      for (const row of validRows) {
        if (row.parent_id) {
          pendingParents.push([String(row.id), String(row.parent_id)]);
          row.parent_id = null;
        }
      }
    }
    const usableCols = columns.filter((col) => validRows.some((r) => col in r));
    if (usableCols.length && validRows.length) {
      const placeholders = usableCols.map(() => "?").join(", ");
      const sql = `INSERT INTO ${table} (${usableCols.join(", ")}) VALUES (${placeholders})`;
      for (let i = 0; i < validRows.length; i += 50) {
        const chunk = validRows.slice(i, i + 50);
        try {
          await db.batch(
            chunk.map((row) =>
              db.prepare(sql).bind(...usableCols.map((col) => {
                const value = row[col];
                return value === undefined ? null : value;
              }))
            )
          );
        } catch (error) {
          if (errors.length < 10) errors.push(`${table}: ${error instanceof Error ? error.message : "gagal insert batch"}`);
          skipped += chunk.length;
          continue;
        }
        restored[table] = (restored[table] ?? 0) + chunk.length;
      }
    } else {
      restored[table] = 0;
    }
    for (const [childId, parentId] of pendingParents) {
      try {
        const targetTable = table === "audit_reports" ? "audit_reports" : "signature_documents";
        await db.prepare(`UPDATE ${targetTable} SET parent_id = ? WHERE id = ?`).bind(parentId, childId).run();
      } catch (error) {
        errors.push(`${table} ${childId} → induk ${parentId}: ${error instanceof Error ? error.message : "gagal"}`);
      }
    }
  }

  await writeLog(db, actor, "BACKUP_RESTORED",
    `Restore backup JSON selesai. Tabel dipulihkan: ${Object.entries(restored).map(([t, n]) => `${t}=${n}`).join(", ") || "tidak ada"}; ${skipped} baris dilewati`);
  return { restored, skipped, errors };
}
