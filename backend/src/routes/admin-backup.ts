import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";

const app = new Hono<Env>();

const databaseTables = [
  {
    name: "users",
    columns: ["id", "nama", "email", "password_hash", "role", "departemen", "is_active", "is_deleted", "created_at"],
    exportSql: "SELECT id, nama, email, role, departemen, is_active, is_deleted, created_at FROM users ORDER BY id",
  },
  {
    name: "findings",
    columns: ["id", "nomor", "no_laporan", "periode", "nama_pt", "judul", "deskripsi", "faktor_penyebab", "indikasi_risiko", "rekomendasi", "action_plan", "tipe_risiko", "nilai_temuan", "prioritas", "status", "created_by", "created_at", "updated_at", "archived_at"],
    exportSql: "SELECT * FROM findings ORDER BY id",
  },
  {
    name: "action_plans",
    columns: ["id", "finding_id", "tindakan", "jenis", "pic_id", "target_tanggal", "status", "verified_by", "verified_at", "verification_note", "created_at", "updated_at", "archived_at"],
    exportSql: "SELECT * FROM action_plans ORDER BY id",
  },
  {
    name: "evidence_files",
    columns: ["id", "action_plan_id", "finding_id", "uploaded_by", "r2_key", "file_name", "content_type", "size_bytes", "created_at"],
    exportSql: "SELECT * FROM evidence_files ORDER BY id",
  },
  {
    name: "comments",
    columns: ["id", "finding_id", "action_plan_id", "user_id", "user_role", "content", "created_at"],
    exportSql: "SELECT * FROM comments ORDER BY id",
  },
  {
    name: "audit_logs",
    columns: ["id", "user_id", "user_nama", "user_role", "action", "details", "created_at"],
    exportSql: "SELECT * FROM audit_logs ORDER BY id",
  },
  {
    name: "master_pt",
    columns: ["id", "nama", "created_at"],
    exportSql: "SELECT * FROM master_pt ORDER BY id",
  },
  {
    name: "action_plan_activities",
    columns: ["id", "action_plan_id", "actor_user_id", "actor_role", "activity_type", "detail", "created_at"],
    exportSql: "SELECT * FROM action_plan_activities ORDER BY id",
  },
  {
    name: "monthly_cutoffs",
    columns: ["id", "period", "period_start", "period_end", "cutoff_at", "total_action_plans", "followed_up_count", "not_followed_up_count", "on_progress_count", "verified_in_period_count", "total_findings", "generated_at", "generation_status"],
    exportSql: "SELECT * FROM monthly_cutoffs ORDER BY id",
  },
  {
    name: "monthly_cutoff_items",
    columns: ["id", "monthly_cutoff_id", "action_plan_id", "finding_id", "pic_id", "followup_flag", "status_at_cutoff", "is_on_progress", "latest_pic_activity_at", "verified_at"],
    exportSql: "SELECT * FROM monthly_cutoff_items ORDER BY id",
  },
  {
    name: "monthly_cutoff_corrections",
    columns: ["id", "monthly_cutoff_id", "actor_user_id", "reason", "before_json", "after_json", "created_at"],
    exportSql: "SELECT * FROM monthly_cutoff_corrections ORDER BY id",
  },
  {
    name: "login_attempts",
    columns: ["email", "failed_count", "locked_until"],
    exportSql: null,
  },
  {
    name: "login_ip_attempts",
    columns: ["ip_hash", "window_start", "failed_count"],
    exportSql: null,
  },
] as const;

const estimateSql = databaseTables.map(({ name, columns }) => {
  const fieldBytes = columns
    .map((column) => `COALESCE(LENGTH(CAST("${column}" AS BLOB)), 0)`)
    .join(" + ");
  return `SELECT '${name}' AS table_name, COUNT(*) AS record_count,
          COALESCE(SUM(${fieldBytes}), 0) AS estimated_bytes FROM "${name}"`;
}).join(" UNION ALL ");

app.get("/summary", async (c) => {
  const [databaseResult, evidenceResult] = await Promise.all([
    c.env.DB.prepare(estimateSql).all<{
      table_name: string;
      record_count: number;
      estimated_bytes: number;
    }>(),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS file_count, COALESCE(SUM(size_bytes), 0) AS tracked_bytes
       FROM evidence_files`
    ).first<{ file_count: number; tracked_bytes: number }>(),
  ]);

  const database = databaseResult.results.reduce(
    (total, table) => ({
      record_count: total.record_count + Number(table.record_count || 0),
      estimated_bytes: total.estimated_bytes + Number(table.estimated_bytes || 0),
    }),
    { record_count: 0, estimated_bytes: 0 }
  );

  return c.json({
    data: {
      database,
      evidence: {
        file_count: Number(evidenceResult?.file_count || 0),
        tracked_bytes: Number(evidenceResult?.tracked_bytes || 0),
      },
    },
  });
});

app.get("/evidence", async (c) => {
  const page = Number(c.req.query("page") || 1);
  const pageSize = 25;
  if (!Number.isInteger(page) || page < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }

  const rows = await c.env.DB.prepare(
    `SELECT ef.id, ef.file_name, ef.content_type, ef.size_bytes, ef.created_at,
            f.nomor AS finding_number, f.judul AS finding_title
     FROM evidence_files ef
     LEFT JOIN findings f ON f.id = ef.finding_id
     ORDER BY ef.created_at DESC, ef.id DESC
     LIMIT ? OFFSET ?`
  ).bind(pageSize, (page - 1) * pageSize).all();

  return c.json({ data: rows.results, page, page_size: pageSize });
});

app.get("/database.json", async (c) => {
  const user = c.get("user");
  await writeLog(c.env.DB, user, "DOWNLOAD_DATABASE_BACKUP", "Mengunduh ekspor data database IA-DS");

  const generatedAt = new Date().toISOString();
  const notes = [
    "File bukti tidak termasuk di JSON ini; unduh semua file bukti dari menu Backup & Storage.",
    "Password hash serta data percobaan login tidak disertakan.",
  ];
  const filename = `ia-ds-database-backup-${generatedAt.slice(0, 10)}.json`;
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start: async (controller) => {
      const write = (value: string) => controller.enqueue(encoder.encode(value));
      try {
        write(`{"format":"ia-ds-database-backup","version":1,"generated_at":${JSON.stringify(generatedAt)},"notes":${JSON.stringify(notes)},"tables":{`);
        let isFirstTable = true;
        for (const table of databaseTables) {
          if (table.exportSql === null) continue;
          if (!isFirstTable) write(",");
          isFirstTable = false;
          write(`${JSON.stringify(table.name)}:[`);

          let offset = 0;
          let isFirstRow = true;
          while (true) {
            const result = await c.env.DB.prepare(`${table.exportSql} LIMIT ? OFFSET ?`)
              .bind(250, offset)
              .all();
            for (const row of result.results) {
              if (!isFirstRow) write(",");
              isFirstRow = false;
              write(JSON.stringify(row));
            }
            if (result.results.length < 250) break;
            offset += result.results.length;
          }
          write("]");
        }
        write("}}");
        controller.close();
      } catch (error) {
        console.error("Failed to stream database backup:", error);
        controller.error(error);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

app.get("/evidence/:id", async (c) => {
  const id = c.req.param("id");
  const evidence = await c.env.DB.prepare(
    "SELECT id, r2_key, file_name, content_type FROM evidence_files WHERE id = ?"
  ).bind(id).first<{
    id: string;
    r2_key: string;
    file_name: string;
    content_type: string | null;
  }>();
  if (!evidence) return c.json({ message: "File bukti tidak ditemukan" }, 404);

  const object = await c.env.EVIDENCE_BUCKET.get(evidence.r2_key);
  if (!object) return c.json({ message: "File fisik tidak ditemukan di R2" }, 404);

  await writeLog(c.env.DB, c.get("user"), "DOWNLOAD_EVIDENCE_BACKUP", `Mengunduh bukti ${evidence.id}`);
  const safeFilename = evidence.file_name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 180) || "evidence";
  return new Response(object.body, {
    headers: {
      "Content-Type": evidence.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${safeFilename}"; filename*=UTF-8''${encodeURIComponent(evidence.file_name)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

export default app;
