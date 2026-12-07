import { Hono } from "hono";
import { Zip, ZipPassThrough, strToU8 } from "fflate";
import type { Env } from "../middleware/auth";
import { auditLogStatement, writeLog } from "../lib/audit";

const app = new Hono<Env>();
const maxFindingIds = 50;

type FindingIdBody = { finding_ids?: unknown };
type FindingIdList = { ids: string[]; placeholders: string };

function readFindingIds(body: FindingIdBody): FindingIdList | null {
  if (!Array.isArray(body.finding_ids) || body.finding_ids.length < 1 ||
      body.finding_ids.length > maxFindingIds) {
    return null;
  }
  const ids = [...new Set(body.finding_ids.filter(
    (id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100
  ))];
  if (ids.length !== body.finding_ids.length) return null;
  return { ids, placeholders: ids.map(() => "?").join(", ") };
}

function safePathSegment(value: string): string {
  return value.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[^A-Za-z0-9._ -]/g, "_").replace(/^\.+$/, "_").slice(0, 100) || "unknown";
}

app.get("/summary", async (c) => {
  const [findings, plans, evidence] = await Promise.all([
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM findings").first<{ count: number }>(),
    c.env.DB.prepare("SELECT COUNT(*) AS count FROM action_plans").first<{ count: number }>(),
    c.env.DB.prepare(
      "SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS tracked_bytes FROM evidence_files"
    ).first<{ file_count: number; tracked_bytes: number }>(),
  ]);

  return c.json({
    data: {
      findings: Number(findings?.count || 0),
      action_plans: Number(plans?.count || 0),
      evidence: {
        file_count: Number(evidence?.file_count || 0),
        tracked_bytes: Number(evidence?.tracked_bytes || 0),
      },
    },
  });
});

app.get("/evidence-integrity", async (c) => {
  const rows = await c.env.DB.prepare("SELECT r2_key FROM evidence_files").all<{ r2_key: string }>();
  const metadataRows = rows.results ?? [];
  const metadataKeys = new Set(metadataRows.map((row) => row.r2_key));
  const objectKeys = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await c.env.EVIDENCE_BUCKET.list({
      prefix: "evidence/",
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    for (const object of page.objects) objectKeys.add(object.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  const missingObjectCount = metadataRows.filter((row) => !objectKeys.has(row.r2_key)).length;
  const missingObjects = [...new Set(metadataRows
    .filter((row) => !objectKeys.has(row.r2_key))
    .map((row) => row.r2_key))];
  const orphanedObjects = [...objectKeys].filter((key) => !metadataKeys.has(key));
  return c.json({
    data: {
      metadata_count: metadataRows.length,
      unique_metadata_key_count: metadataKeys.size,
      duplicate_metadata_key_count: metadataRows.length - metadataKeys.size,
      object_count: objectKeys.size,
      missing_object_count: missingObjectCount,
      orphaned_object_count: orphanedObjects.length,
      missing_object_samples: missingObjects.slice(0, 20),
      orphaned_object_samples: orphanedObjects.slice(0, 20),
      automatic_cleanup: false,
    },
  });
});

app.get("/findings", async (c) => {
  const requestedPage = Number(c.req.query("page") || 1);
  const pageSize = 50;
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }

  const count = await c.env.DB.prepare("SELECT COUNT(*) AS total FROM findings")
    .first<{ total: number }>();
  const total = Number(count?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const result = await c.env.DB.prepare(
    `SELECT f.id, f.judul, f.nama_pt, f.status, f.created_at, f.archived_at,
            COUNT(DISTINCT ef.id) AS evidence_count,
            COALESCE(SUM(ef.size_bytes), 0) AS evidence_bytes
     FROM findings f
     LEFT JOIN evidence_files ef ON ef.finding_id = f.id
     GROUP BY f.id
     ORDER BY f.created_at DESC, f.id
     LIMIT ? OFFSET ?`
  ).bind(pageSize, (page - 1) * pageSize).all();

  return c.json({ data: result.results, page, total, total_pages: totalPages });
});

app.get("/evidence", async (c) => {
  const requestedPage = Number(c.req.query("page") || 1);
  const query = (c.req.query("q") || "").trim();
  const pageSize = 20;
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }
  if (query.length > 200) return c.json({ message: "Pencarian maksimal 200 karakter" }, 400);

  const filter = `WHERE f.archived_at IS NULL AND ap.archived_at IS NULL
      AND ap.status IN ('Belum Jalan', 'Jalan', 'Perlu Perbaikan')${
    query ? " AND (f.judul LIKE ? OR f.nomor LIKE ? OR ef.file_name LIKE ?)" : ""
  }`;
  const search = query ? [`%${query}%`, `%${query}%`, `%${query}%`] : [];
  const count = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total
     FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     JOIN findings f ON f.id = ef.finding_id
     ${filter}`
  ).bind(...search).first<{ total: number }>();
  const total = Number(count?.total || 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const result = await c.env.DB.prepare(
    `SELECT ef.id, ef.file_name, ef.size_bytes, ef.created_at, f.judul AS finding_title,
            f.nomor AS finding_number, ap.status AS action_plan_status
     FROM evidence_files ef
     JOIN action_plans ap ON ap.id = ef.action_plan_id
     JOIN findings f ON f.id = ef.finding_id
     ${filter}
     ORDER BY ef.created_at DESC, ef.id
     LIMIT ? OFFSET ?`
  ).bind(...search, pageSize, (page - 1) * pageSize).all();
  return c.json({ data: result.results ?? [], page, total, total_pages: totalPages });
});

app.post("/findings/export-data", async (c) => {
  const body = await c.req.json<FindingIdBody>().catch(() => null);
  const selection = body && readFindingIds(body);
  if (!selection) {
    return c.json({ message: `Pilih 1 sampai ${maxFindingIds} temuan untuk diekspor` }, 400);
  }

  const { ids, placeholders } = selection;
  const findingQuery = `SELECT f.id AS "ID Temuan", f.nomor AS "Nomor Temuan",
      f.no_laporan AS "Nomor Laporan", f.periode AS "Periode", f.nama_pt AS "Nama PT",
      f.judul AS "Judul", f.deskripsi AS "Deskripsi", f.faktor_penyebab AS "Faktor Penyebab",
      f.indikasi_risiko AS "Indikasi Risiko", f.rekomendasi AS "Rekomendasi",
      f.action_plan AS "Rencana Tindakan", f.tipe_risiko AS "Tipe Risiko",
      f.nilai_temuan AS "Nilai Temuan", f.prioritas AS "Prioritas", f.status AS "Status",
      CASE WHEN creator.is_deleted = 1 THEN 'Akun dihapus' ELSE creator.nama END AS "Dibuat Oleh",
      f.created_at AS "Dibuat Pada", f.updated_at AS "Diperbarui Pada",
      f.archived_at AS "Diarsipkan Pada"
    FROM findings f LEFT JOIN users creator ON creator.id = f.created_by
    WHERE f.id IN (${placeholders}) ORDER BY f.nomor`;
  const findingResult = await c.env.DB.prepare(findingQuery).bind(...ids).all();
  if (findingResult.results.length !== ids.length) {
    return c.json({ message: "Satu atau lebih temuan tidak ditemukan" }, 404);
  }

  const [
    plans,
    comments,
    activities,
    cutoffs,
    evidence,
  ] = await Promise.all([
    c.env.DB.prepare(
      `SELECT f.nomor AS "Nomor Temuan", ap.id AS "ID Tindak Lanjut",
              ap.tindakan AS "Tindak Lanjut", 'Tindak Lanjut' AS "Kategori",
              CASE WHEN pic.is_deleted = 1 THEN 'PIC dihapus' ELSE pic.nama END AS "PIC",
              CASE WHEN pic.is_deleted = 1 THEN NULL ELSE pic.email END AS "Email PIC",
              ap.target_tanggal AS "Tanggal Target", ap.status AS "Status",
              ap.verification_note AS "Catatan Verifikasi",
              ap.created_at AS "Dibuat Pada", ap.updated_at AS "Diperbarui Pada",
              ap.archived_at AS "Diarsipkan Pada"
       FROM action_plans ap JOIN findings f ON f.id = ap.finding_id
       JOIN users pic ON pic.id = ap.pic_id
       WHERE ap.finding_id IN (${placeholders}) ORDER BY f.nomor, ap.created_at`
    ).bind(...ids).all(),
    c.env.DB.prepare(
      `SELECT f.nomor AS "Nomor Temuan", cm.action_plan_id AS "ID Tindak Lanjut",
              CASE WHEN u.is_deleted = 1 THEN 'Akun dihapus' ELSE u.nama END AS "Pengguna",
              cm.user_role AS "Role", cm.content AS "Komentar", cm.created_at AS "Dibuat Pada"
       FROM comments cm JOIN findings f ON f.id = cm.finding_id
       JOIN users u ON u.id = cm.user_id
       WHERE cm.finding_id IN (${placeholders}) ORDER BY f.nomor, cm.created_at`
    ).bind(...ids).all(),
    c.env.DB.prepare(
      `SELECT f.nomor AS "Nomor Temuan", apa.action_plan_id AS "ID Tindak Lanjut",
              CASE WHEN u.is_deleted = 1 THEN 'Akun dihapus' ELSE u.nama END AS "Pengguna",
              apa.actor_role AS "Role", apa.activity_type AS "Aktivitas",
              apa.detail AS "Rincian", apa.created_at AS "Dibuat Pada"
       FROM action_plan_activities apa JOIN action_plans ap ON ap.id = apa.action_plan_id
       JOIN findings f ON f.id = ap.finding_id
       JOIN users u ON u.id = apa.actor_user_id
       WHERE f.id IN (${placeholders}) ORDER BY f.nomor, apa.created_at`
    ).bind(...ids).all(),
    c.env.DB.prepare(
      `SELECT mc.period AS "Periode Laporan", f.nomor AS "Nomor Temuan",
              mci.followup_flag AS "Follow-up PIC", mci.status_at_cutoff AS "Status Saat Snapshot",
              mci.is_on_progress AS "Dalam Proses", mci.latest_pic_activity_at AS "Aktivitas PIC Terakhir",
              mci.verified_at AS "Diverifikasi Pada"
       FROM monthly_cutoff_items mci JOIN monthly_cutoffs mc ON mc.id = mci.monthly_cutoff_id
       JOIN findings f ON f.id = mci.finding_id
       WHERE mci.finding_id IN (${placeholders}) ORDER BY mc.period, f.nomor`
    ).bind(...ids).all(),
    c.env.DB.prepare(
      `SELECT f.nomor AS "Nomor Temuan", ef.id AS "ID Evidence",
              ef.file_name AS "Nama File", ef.content_type AS "Jenis File",
              ef.size_bytes AS "Ukuran (byte)", ef.created_at AS "Diunggah Pada"
       FROM evidence_files ef JOIN findings f ON f.id = ef.finding_id
       WHERE ef.finding_id IN (${placeholders}) ORDER BY f.nomor, ef.created_at`
    ).bind(...ids).all(),
  ]);

  await writeLog(c.env.DB, c.get("user"), "EXPORT_FINDING_BACKUP", `Mengekspor ${ids.length} temuan ke Excel`);
  return c.json({
    data: {
      findings: findingResult.results,
      action_plans: plans.results,
      comments: comments.results,
      activities: activities.results,
      monthly_snapshots: cutoffs.results,
      evidence: evidence.results,
    },
  });
});

app.post("/evidence.zip", async (c) => {
  const body = await c.req.json<FindingIdBody & { all?: unknown }>().catch(() => null);
  const allEvidence = body?.all === true && body.finding_ids === undefined;
  const selection = body && !allEvidence ? readFindingIds(body) : null;
  if (!allEvidence && !selection) {
    return c.json({ message: `Pilih semua evidence atau 1 sampai ${maxFindingIds} temuan untuk membuat ZIP` }, 400);
  }

  const ids = selection?.ids ?? [];
  const whereSql = allEvidence ? "" : `WHERE ef.finding_id IN (${selection?.placeholders})`;
  const countResult = allEvidence
    ? null
    : await c.env.DB.prepare(
        `SELECT COUNT(*) AS count
         FROM evidence_files ef JOIN findings f ON f.id = ef.finding_id ${whereSql}`
      ).bind(...ids).first<{ count: number }>();
  const fileCount = Number(countResult?.count || 0);

  await writeLog(
    c.env.DB,
    c.get("user"),
    "DOWNLOAD_EVIDENCE_ZIP",
    allEvidence
      ? "Membuat ZIP seluruh object R2 di prefix evidence/"
      : `Membuat ZIP berisi ${fileCount} file evidence`
  );
  const zipStream = new ReadableStream<Uint8Array>({
    start(controller) {
      const zip = new Zip((error, chunk, final) => {
        if (error) {
          controller.error(error);
          return;
        }
        if (chunk.length > 0) controller.enqueue(chunk);
        if (final) controller.close();
      });

      void (async () => {
        const readme = strToU8(
          `IA-DS evidence backup\nAll objects under the evidence/ R2 prefix are included.\nTracked files are organized by finding number; untracked objects are under untracked/.\n`
        );
        const readmeFile = new ZipPassThrough("README.txt");
        zip.add(readmeFile);
        readmeFile.push(readme, true);

        const appendEvidence = async (
          item: { id: string; r2_key: string; file_name: string; nomor: string },
          fallbackPath?: string
        ) => {
          const object = await c.env.EVIDENCE_BUCKET.get(item.r2_key);
          if (!object) throw new Error(`Evidence object is missing from R2: ${item.id}`);
          const filename = safePathSegment(item.file_name);
          const entryName = fallbackPath
            ? `${fallbackPath}/${item.id}_${filename}`
            : `${safePathSegment(item.nomor)}/${item.id}_${filename}`;
          const zipFile = new ZipPassThrough(entryName);
          zip.add(zipFile);

          const reader = object.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) zipFile.push(value);
            }
            zipFile.push(new Uint8Array(0), true);
          } finally {
            reader.releaseLock();
          }
        };

        if (allEvidence) {
          let cursor: string | undefined;
          do {
            const page = await c.env.EVIDENCE_BUCKET.list({
              prefix: "evidence/",
              limit: 50,
              ...(cursor ? { cursor } : {}),
            });
            const keys = page.objects.map((object) => object.key);
            const trackedByKey = new Map<string, {
              id: string;
              r2_key: string;
              file_name: string;
              nomor: string;
            }>();

            if (keys.length > 0) {
              const tracked = await c.env.DB.prepare(
                `SELECT ef.id, ef.r2_key, ef.file_name, f.nomor
                 FROM evidence_files ef JOIN findings f ON f.id = ef.finding_id
                 WHERE ef.r2_key IN (${keys.map(() => "?").join(", ")})`
              ).bind(...keys).all<{
                id: string;
                r2_key: string;
                file_name: string;
                nomor: string;
              }>();
              for (const item of tracked.results) trackedByKey.set(item.r2_key, item);
            }

            for (const object of page.objects) {
              const tracked = trackedByKey.get(object.key);
              if (tracked) {
                await appendEvidence(tracked);
              } else {
                const keyParts = object.key.split("/");
                const name = keyParts[keyParts.length - 1] || "untracked-evidence";
                const id = name.split(".")[0] || "untracked";
                await appendEvidence(
                  { id, r2_key: object.key, file_name: name, nomor: "untracked" },
                  "untracked"
                );
              }
            }
            cursor = page.truncated ? page.cursor : undefined;
          } while (cursor);
        } else {
          const pageSize = 50;
          for (let offset = 0; offset < fileCount; offset += pageSize) {
            const filesSql = `SELECT ef.id, ef.r2_key, ef.file_name, f.nomor
              FROM evidence_files ef JOIN findings f ON f.id = ef.finding_id
              ${whereSql}
              ORDER BY f.nomor, ef.created_at, ef.id LIMIT ? OFFSET ?`;
            const page = await c.env.DB.prepare(filesSql).bind(...ids, pageSize, offset).all<{
            id: string;
            r2_key: string;
            file_name: string;
            nomor: string;
          }>();
            for (const item of page.results) {
              await appendEvidence(item);
            }
          }
        }
        zip.end();
      })().catch((error: unknown) => {
        console.error("Failed to stream evidence ZIP:", error);
        zip.terminate();
        controller.error(error);
      });
    },
  });

  const filename = `ia-ds-evidence-backup-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(zipStream, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

app.delete("/findings/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<{ backup_confirmed?: unknown; confirm_title?: unknown }>().catch(() => null);
  if (body?.backup_confirmed !== true || typeof body.confirm_title !== "string") {
    return c.json({ message: "Konfirmasi bahwa backup sudah disimpan wajib diisi" }, 400);
  }

  const finding = await c.env.DB.prepare(
    "SELECT id, nomor, judul FROM findings WHERE id = ?"
  ).bind(id).first<{ id: string; nomor: string; judul: string }>();
  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  if (body.confirm_title.trim() !== finding.judul) {
    return c.json({ message: "Judul temuan untuk konfirmasi tidak cocok" }, 400);
  }

  const trackedEvidence = await c.env.DB.prepare(
    "SELECT COUNT(*) AS count FROM evidence_files WHERE finding_id = ?"
  ).bind(id).first<{ count: number }>();
  const r2Keys: string[] = [];
  let r2Cursor: string | undefined;
  do {
    const page = await c.env.EVIDENCE_BUCKET.list({
      prefix: `evidence/${id}/`,
      limit: 100,
      ...(r2Cursor ? { cursor: r2Cursor } : {}),
    });
    r2Keys.push(...page.objects.map((object) => object.key));
    r2Cursor = page.truncated ? page.cursor : undefined;
  } while (r2Cursor);
  const snapshots = await c.env.DB.prepare(
    `SELECT mc.id, mc.period, mc.period_end, mc.total_action_plans, mc.followed_up_count,
            mc.not_followed_up_count, mc.on_progress_count,
            mc.verified_in_period_count, mc.total_findings,
            (SELECT COUNT(*) FROM monthly_cutoff_items mci
             WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id != ?) AS after_action_plans,
            (SELECT SUM(CASE WHEN mci.followup_flag = 'Follow-up' THEN 1 ELSE 0 END)
             FROM monthly_cutoff_items mci
             WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id != ?) AS after_followed_up,
            (SELECT SUM(CASE WHEN mci.followup_flag = 'Tidak ada follow-up' THEN 1 ELSE 0 END)
             FROM monthly_cutoff_items mci
             WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id != ?) AS after_not_followed_up,
            (SELECT SUM(CASE WHEN mci.is_on_progress = 1 THEN 1 ELSE 0 END)
             FROM monthly_cutoff_items mci
             WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id != ?) AS after_on_progress,
            (SELECT SUM(CASE WHEN mci.verified_at IS NOT NULL THEN 1 ELSE 0 END)
             FROM monthly_cutoff_items mci
             WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id != ?) AS after_verified,
            (SELECT COUNT(*) FROM findings f
             WHERE f.created_at <= mc.period_end
               AND (f.archived_at IS NULL OR f.archived_at > mc.period_end)
               AND f.id != ?) AS after_findings
     FROM monthly_cutoffs mc
     WHERE mc.generation_status = 'Final'
       AND EXISTS (SELECT 1 FROM monthly_cutoff_items mci
                   WHERE mci.monthly_cutoff_id = mc.id AND mci.finding_id = ?)`
  ).bind(id, id, id, id, id, id, id).all<{
    id: string;
    period: string;
    period_end: string;
    total_action_plans: number;
    followed_up_count: number;
    not_followed_up_count: number;
    on_progress_count: number;
    verified_in_period_count: number;
    total_findings: number;
    after_action_plans: number;
    after_followed_up: number | null;
    after_not_followed_up: number | null;
    after_on_progress: number | null;
    after_verified: number | null;
    after_findings: number;
  }>();

  for (const key of r2Keys) {
    await c.env.EVIDENCE_BUCKET.delete(key);
  }

  const statements: D1PreparedStatement[] = [];
  for (const snapshot of snapshots.results) {
    const before = {
      total_action_plans: snapshot.total_action_plans,
      followed_up_count: snapshot.followed_up_count,
      not_followed_up_count: snapshot.not_followed_up_count,
      on_progress_count: snapshot.on_progress_count,
      verified_in_period_count: snapshot.verified_in_period_count,
      total_findings: snapshot.total_findings,
    };
    const after = {
      total_action_plans: snapshot.after_action_plans,
      followed_up_count: snapshot.after_followed_up || 0,
      not_followed_up_count: snapshot.after_not_followed_up || 0,
      on_progress_count: snapshot.after_on_progress || 0,
      verified_in_period_count: snapshot.after_verified || 0,
      total_findings: snapshot.after_findings,
    };
    statements.push(c.env.DB.prepare(
      `INSERT INTO monthly_cutoff_corrections
       (id, monthly_cutoff_id, actor_user_id, reason, before_json, after_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      crypto.randomUUID(),
      snapshot.id,
      user.id,
      `Penghapusan permanen temuan ${finding.nomor}; detail terkait dihapus dan ringkasan dihitung ulang.`,
      JSON.stringify(before),
      JSON.stringify(after),
      new Date().toISOString()
    ));
    statements.push(c.env.DB.prepare(
      "INSERT INTO finding_purge_snapshot_scope (monthly_cutoff_id) VALUES (?)"
    ).bind(snapshot.id));
    statements.push(c.env.DB.prepare(
      `UPDATE monthly_cutoffs SET total_action_plans = ?, followed_up_count = ?,
              not_followed_up_count = ?, on_progress_count = ?,
              verified_in_period_count = ?, total_findings = ? WHERE id = ?`
    ).bind(
      after.total_action_plans,
      after.followed_up_count,
      after.not_followed_up_count,
      after.on_progress_count,
      after.verified_in_period_count,
      after.total_findings,
      snapshot.id
    ));
  }

  statements.push(
    c.env.DB.prepare("DELETE FROM notifications WHERE finding_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM comments WHERE finding_id = ?").bind(id),
    c.env.DB.prepare(
      `DELETE FROM action_plan_activities
       WHERE action_plan_id IN (SELECT id FROM action_plans WHERE finding_id = ?)`
    ).bind(id),
    c.env.DB.prepare("DELETE FROM monthly_cutoff_items WHERE finding_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM evidence_files WHERE finding_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM action_plans WHERE finding_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM findings WHERE id = ?").bind(id),
    ...snapshots.results.map((snapshot) =>
      c.env.DB.prepare(
        "DELETE FROM finding_purge_snapshot_scope WHERE monthly_cutoff_id = ?"
      ).bind(snapshot.id)
    ),
    auditLogStatement(
      c.env.DB,
      user,
      "PURGE_FINDING",
      `Menghapus permanen temuan "${finding.judul}", ${r2Keys.length} object R2 (${trackedEvidence?.count || 0} tercatat), dan ${snapshots.results.length} data snapshot.`
    )
  );
  await c.env.DB.batch(statements);

  return c.json({
    message: `Temuan "${finding.judul}" dan ${r2Keys.length} object evidence dihapus permanen.`,
    affected_snapshots: snapshots.results.length,
  });
});

export default app;
