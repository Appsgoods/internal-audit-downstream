import { Hono } from "hono";
import * as XLSX from "xlsx";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { analyzeRows, type AnalyticsCell, type AnalyticsResult } from "../lib/analytics";
import {
  ANALYTICS_TEMPLATE_TYPES,
  buildAnalyticsTemplate,
  isAnalyticsTemplateType,
} from "../lib/analytics-templates";
import { isValidDate } from "../lib/validation";
import { demoCreatorCondition, demoFlag, isDemoActor } from "../lib/demo-scope";

const app = new Hono<Env>();
const writeRoles = allow("Admin", "Auditor");

function cellValue(value: unknown): AnalyticsCell {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  return null;
}

// Template Excel per jenis dataset: sheet pertama berisi header + contoh baris
// yang memicu red flag, sheet kedua berisi petunjuk pengisian.
app.get("/template", async (c) => {
  const type = c.req.query("type");
  if (!isAnalyticsTemplateType(type)) {
    return c.json({
      message: `Jenis template tidak valid. Pilih salah satu: ${ANALYTICS_TEMPLATE_TYPES.join(", ")}.`,
    }, 400);
  }
  const template = buildAnalyticsTemplate(type);
  return new Response(template.buffer, {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${template.filename}"`,
      "Cache-Control": "no-store",
    },
  });
});

app.post("/import", writeRoles, async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas Excel/CSV wajib diisi" }, 400);
  if (file.size > 10 * 1024 * 1024) return c.json({ message: "Ukuran berkas maksimal 10MB" }, 400);
  const thresholdRaw = form.threshold ? Number(form.threshold) : undefined;
  const threshold = thresholdRaw !== undefined && Number.isFinite(thresholdRaw) && thresholdRaw > 0 ? thresholdRaw : undefined;

  let rows: AnalyticsCell[][];
  try {
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) return c.json({ message: "Spreadsheet tidak memiliki sheet" }, 400);
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true }) as unknown[][];
    rows = aoa.map((row) => row.map(cellValue));
  } catch {
    return c.json({ message: "Berkas tidak terbaca sebagai Excel/CSV" }, 400);
  }

  const result: AnalyticsResult = analyzeRows(rows, threshold);
  if (result.total_rows === 0) {
    return c.json({ message: "Tidak ada baris data yang terbaca (periksa baris header dan isi berkas)" }, 400);
  }
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    "INSERT INTO analytics_imports (id, filename, dataset_type, total_rows, flagged_count, result_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, file.name.slice(0, 200), result.dataset_type, result.total_rows, result.flagged.length, JSON.stringify(result), user.id, now).run();
  await writeLog(c.env.DB, user, "ANALYTICS_IMPORTED",
    `Import analitik ${file.name}: jenis ${result.dataset_type}, ${result.total_rows} baris, ${result.flagged.length} red flag`);
  return c.json({ id, ...result, message: `Analisis selesai: ${result.flagged.length} baris ditandai dari ${result.total_rows} baris data` }, 201);
});

app.get("/imports", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT a.id, a.filename, a.dataset_type, a.total_rows, a.flagged_count, a.created_at, u.nama AS created_by_nama
     FROM analytics_imports a LEFT JOIN users u ON u.id = a.created_by
     WHERE ${demoCreatorCondition("a.created_by", user)}
     ORDER BY a.created_at DESC LIMIT 100`
  ).all();
  return c.json({ data: rows.results });
});

app.get("/imports/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const row = await c.env.DB.prepare(
    `SELECT id, filename, dataset_type, total_rows, flagged_count, result_json, created_at FROM analytics_imports
     WHERE id = ? AND ${demoCreatorCondition("created_by", user)}`
  ).bind(id).first<any>();
  if (!row) return c.json({ message: "Import analitik tidak ditemukan" }, 404);
  let result: AnalyticsResult | null = null;
  try {
    result = JSON.parse(row.result_json) as AnalyticsResult;
  } catch {
    result = null;
  }
  return c.json({ data: { ...row, result_json: undefined, result } });
});

// Ubah satu red flag menjadi temuan audit nyata (tetap lewat alur verifikasi).
app.post("/imports/:id/flags/:index/finding", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const index = Number(c.req.param("index"));
  const body = await c.req.json<any>().catch(() => ({}));
  const picId = String(body.pic_id || "");
  const target = String(body.target_tanggal || "");
  const prioritas = String(body.prioritas || "Sedang");
  if (!Number.isInteger(index) || index < 0) return c.json({ message: "Indeks flag tidak valid" }, 400);
  if (!picId || !target) return c.json({ message: "PIC dan target tanggal wajib dipilih" }, 400);
  if (!isValidDate(target)) return c.json({ message: "Tanggal target tidak valid" }, 400);
  if (!["Tinggi", "Sedang", "Rendah"].includes(prioritas)) return c.json({ message: "Prioritas tidak valid" }, 400);
  const pic = await c.env.DB.prepare("SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_demo = ?")
    .bind(picId, demoFlag(user)).first();
  if (!pic) return c.json({ message: "PIC tidak ditemukan atau tidak aktif" }, 400);

  const row = await c.env.DB.prepare(
    `SELECT * FROM analytics_imports WHERE id = ? AND ${demoCreatorCondition("created_by", user)}`
  ).bind(id).first<any>();
  if (!row) return c.json({ message: "Import analitik tidak ditemukan" }, 404);
  let result: AnalyticsResult;
  try {
    result = JSON.parse(row.result_json) as AnalyticsResult;
  } catch {
    return c.json({ message: "Data hasil analitik rusak" }, 500);
  }
  const flag = result.flagged[index];
  if (!flag) return c.json({ message: "Baris red flag tidak ditemukan" }, 404);

  const now = new Date().toISOString();
  const findingId = crypto.randomUUID();
  const nomor = `${isDemoActor(user) ? "DEMO-IA" : "IA"}-${now.slice(0, 10).replace(/-/g, "")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const judul = `Red flag ${result.dataset_type}: ${flag.label}`.slice(0, 250);
  const dataLines = Object.entries(flag.data).map(([k, v]) => `${k}: ${v}`).join("; ");
  const deskripsi = `Hasil analisis red-flag dari berkas ${row.filename} baris ${flag.row}.\nAlasan: ${flag.reasons.join("; ")}.\nData: ${dataLines}`.slice(0, 10000);
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO findings
        (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at, updated_at, is_demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Operasional', 0, 'Open', ?, ?, ?, ?)`
    ).bind(
      findingId, nomor, `ANALYTICS-${now.slice(0, 10)}`, String(new Date().getFullYear()),
      `Analisis ${result.dataset_type}`.slice(0, 150), judul, deskripsi,
      "Tindak lanjuti red flag: verifikasi penyebab dan susun action plan perbaikan", prioritas, user.id, now, now, demoFlag(user)
    ),
    c.env.DB.prepare(
      `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at, updated_at)
       VALUES (?, ?, ?, 'Korektif', ?, ?, 'Belum Jalan', ?, ?)`
    ).bind(crypto.randomUUID(), findingId, "Tindak lanjuti red flag: verifikasi penyebab dan susun action plan perbaikan", picId, target, now, now),
    c.env.DB.prepare(
      `INSERT INTO finding_activities (id, finding_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
       VALUES (?, ?, ?, ?, 'FINDING_CREATE', ?, 'Open', ?)`
    ).bind(crypto.randomUUID(), findingId, user.id, user.role, `Temuan dibuat dari red flag analitik: ${judul}`, now),
  ]);
  await writeLog(c.env.DB, user, "ANALYTICS_FLAG_TO_FINDING", `Red flag analitik menjadi temuan: ${judul}`, findingId);
  return c.json({ id: findingId, nomor }, 201);
});

export default app;
