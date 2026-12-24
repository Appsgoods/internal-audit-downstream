// Template Format Report (Executive Summary, Audit Report, temuan, tanda
// tangan) yang dapat diedit Admin. Seluruh teks statis berada di sini sebagai
// default; nilai perusahaan, orang, jabatan, kota, dan tanggal selalu diambil
// dari branding/pengaturan dan data penugasan saat report disusun.

export type ReportTemplateConfig = {
  executive: {
    title: string;
    opening: string;
    intro: string;
    closing_risk: string;
    closing_main: string;
    thanks: string;
  };
  audit: {
    title: string;
    audit_title_prefix: string;
    labels: {
      no_ar: string;
      team: string;
      penanggung_jawab: string;
      team_leader: string;
      anggota: string;
      tanggal: string;
      periode: string;
      dasar: string;
      scope: string;
      scope_header: string;
      tujuan: string;
      teknik: string;
      latar: string;
      hasil: string;
      overview: string;
      sumber_data: string;
    };
    default_scope: string[];
    default_tujuan: string[];
    default_teknik: string[];
  };
  finding: {
    confirmation_prefix: string;
    faktor_label: string;
    indikasi_label: string;
    kriteria_prefix: string;
    rekomendasi_label: string;
    action_label: string;
  };
  signers: Array<{ jabatan: string }>;
  blocks?: Array<{ id: string; visible: boolean }>;
  meta?: {
    drafted_by?: string | null;
    drafted_at?: string | null;
    approved_by?: string | null;
    approved_at?: string | null;
    version?: number;
  };
};

export const REPORT_BLOCK_IDS = ["cover", "executive_summary", "audit_report", "findings", "signature", "distribution"] as const;
export type ReportBlockId = (typeof REPORT_BLOCK_IDS)[number];
export const REPORT_BLOCK_LABELS: Record<ReportBlockId, string> = {
  cover: "Cover (tanpa TTD)",
  executive_summary: "Executive Summary (memo)",
  audit_report: "Metadata & Audit Report",
  findings: "Uraian Temuan",
  signature: "Lembar Tanda Tangan",
  distribution: "Lembar Distribusi",
};
export const DEFAULT_REPORT_BLOCKS: Array<{ id: ReportBlockId; visible: boolean }> = REPORT_BLOCK_IDS.map((id) => ({
  id,
  visible: id !== "distribution",
}));

export const DEFAULT_REPORT_TEMPLATE: ReportTemplateConfig = {
  executive: {
    title: "EXECUTIVE SUMMARY",
    opening:
      "Berdasarkan penugasan audit, kami telah melakukan pemeriksaan pada area {{area_audit}} untuk periode {{periode}}. Pemeriksaan dilakukan melalui pengujian dokumen, wawancara dengan pihak terkait, konfirmasi, serta analisis data pendukung atas aktivitas yang menjadi objek pemeriksaan.",
    intro:
      "Berdasarkan hasil pemeriksaan, terdapat beberapa permasalahan yang perlu ditindaklanjuti dan perlu menjadi perhatian semua pihak yaitu:",
    closing_risk:
      "Selain permasalahan yang diuraikan di atas, masih terdapat temuan lain dengan indikasi risiko menengah yang telah kami sampaikan pada Audit Report terlampir untuk ditindaklanjuti sesuai ketentuan.",
    closing_main:
      "Demikian ikhtisar hasil pemeriksaan yang dapat disampaikan. Kami harapkan tanggapan serta tindak lanjut atas rekomendasi pada Audit Report terlampir.",
    thanks: "Terima kasih atas perhatian dan kerja samanya.",
  },
  audit: {
    title: "AUDIT REPORT",
    audit_title_prefix: "GENERAL AUDIT",
    labels: {
      no_ar: "No. AR",
      team: "Tim Pemeriksa",
      penanggung_jawab: "Penanggung Jawab",
      team_leader: "Team Leader",
      anggota: "Anggota",
      tanggal: "Tanggal Pemeriksaan",
      periode: "Periode Pemeriksaan",
      dasar: "DASAR PEMERIKSAAN",
      scope: "SCOPE PEMERIKSAAN",
      scope_header: "Scope Pemeriksaan",
      tujuan: "TUJUAN PEMERIKSAAN",
      teknik: "TEKNIK PEMERIKSAAN",
      latar: "LATAR BELAKANG",
      hasil: "HASIL PEMERIKSAAN",
      overview: "Overview",
      sumber_data: "Sumber Data",
    },
    default_scope: [
      "Prosedur dan dokumen pendukung atas transaksi pada area yang diperiksa.",
      "Kepatuhan terhadap kebijakan dan prosedur internal yang berlaku.",
      "Pengujian atas data pendukung yang diserahkan oleh unit terkait.",
    ],
    default_tujuan: [
      "Menilai efisiensi dan efektivitas pengendalian internal pada area yang diperiksa.",
      "Memastikan kepatuhan terhadap kebijakan, prosedur, dan ketentuan yang berlaku.",
      "Mengidentifikasi risiko dan peluang perbaikan beserta rekomendasi tindak lanjut.",
    ],
    default_teknik: [
      "Analisis dokumen dan data pendukung.",
      "Wawancara dan konfirmasi dengan pihak terkait.",
      "Pengujian sampel atas transaksi terpilih.",
      "Observasi lapangan bila diperlukan.",
    ],
  },
  finding: {
    confirmation_prefix: "Hasil konfirmasi dengan",
    faktor_label: "Faktor Penyebab :",
    indikasi_label: "Indikasi Risiko :",
    kriteria_prefix: "Idealnya,",
    rekomendasi_label: "Rekomendasi :",
    action_label: "Action Plan Management :",
  },
  signers: [{ jabatan: "Penanggung Jawab" }, { jabatan: "Team Leader" }, { jabatan: "Auditor" }],
  blocks: DEFAULT_REPORT_BLOCKS.map((b) => ({ ...b })),
};

const MAX_TEXT = 5000;
const MAX_LIST_ITEMS = 50;
const MAX_ITEM = 1000;

function text(value: unknown, fallback: string, max = MAX_TEXT): string {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/\u0000/g, "").trim().slice(0, max);
  return cleaned || fallback;
}

function list(value: unknown, fallback: string[]): string[] {
  const raw: unknown[] = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\r?\n/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\u0000/g, "").trim().slice(0, MAX_ITEM);
    if (cleaned) out.push(cleaned);
    if (out.length >= MAX_LIST_ITEMS) break;
  }
  return out.length ? out : [...fallback];
}

export function sanitizeReportTemplate(input: unknown): ReportTemplateConfig {
  const d = DEFAULT_REPORT_TEMPLATE;
  const src = input && typeof input === "object" ? (input as Record<string, any>) : {};
  const exec = src.executive ?? {};
  const audit = src.audit ?? {};
  const labels = audit.labels ?? {};
  const finding = src.finding ?? {};
  const signersRaw = Array.isArray(src.signers) ? src.signers : d.signers;
  const signers = signersRaw
    .map((item: unknown) => {
      const jabatan = typeof item === "string" ? item : (item as { jabatan?: unknown })?.jabatan;
      return typeof jabatan === "string" ? { jabatan: jabatan.replace(/\s+/g, " ").trim().slice(0, 120) } : null;
    })
    .filter((item: { jabatan: string } | null): item is { jabatan: string } => Boolean(item?.jabatan))
    .slice(0, 10);
  return {
    executive: {
      title: text(exec.title, d.executive.title, 120),
      opening: text(exec.opening, d.executive.opening),
      intro: text(exec.intro, d.executive.intro),
      closing_risk: text(exec.closing_risk, d.executive.closing_risk),
      closing_main: text(exec.closing_main, d.executive.closing_main),
      thanks: text(exec.thanks, d.executive.thanks),
    },
    audit: {
      title: text(audit.title, d.audit.title, 120),
      audit_title_prefix: text(audit.audit_title_prefix, d.audit.audit_title_prefix, 120),
      labels: {
        no_ar: text(labels.no_ar, d.audit.labels.no_ar, 80),
        team: text(labels.team, d.audit.labels.team, 80),
        penanggung_jawab: text(labels.penanggung_jawab, d.audit.labels.penanggung_jawab, 80),
        team_leader: text(labels.team_leader, d.audit.labels.team_leader, 80),
        anggota: text(labels.anggota, d.audit.labels.anggota, 80),
        tanggal: text(labels.tanggal, d.audit.labels.tanggal, 80),
        periode: text(labels.periode, d.audit.labels.periode, 80),
        dasar: text(labels.dasar, d.audit.labels.dasar, 120),
        scope: text(labels.scope, d.audit.labels.scope, 120),
        scope_header: text(labels.scope_header, d.audit.labels.scope_header, 120),
        tujuan: text(labels.tujuan, d.audit.labels.tujuan, 120),
        teknik: text(labels.teknik, d.audit.labels.teknik, 120),
        latar: text(labels.latar, d.audit.labels.latar, 120),
        hasil: text(labels.hasil, d.audit.labels.hasil, 120),
        overview: text(labels.overview, d.audit.labels.overview, 80),
        sumber_data: text(labels.sumber_data, d.audit.labels.sumber_data, 80),
      },
      default_scope: list(audit.default_scope, d.audit.default_scope),
      default_tujuan: list(audit.default_tujuan, d.audit.default_tujuan),
      default_teknik: list(audit.default_teknik, d.audit.default_teknik),
    },
    finding: {
      confirmation_prefix: text(finding.confirmation_prefix, d.finding.confirmation_prefix, 200),
      faktor_label: text(finding.faktor_label, d.finding.faktor_label, 80),
      indikasi_label: text(finding.indikasi_label, d.finding.indikasi_label, 80),
      kriteria_prefix: text(finding.kriteria_prefix, d.finding.kriteria_prefix, 200),
      rekomendasi_label: text(finding.rekomendasi_label, d.finding.rekomendasi_label, 80),
      action_label: text(finding.action_label, d.finding.action_label, 80),
    },
    signers: signers.length ? signers : [...d.signers],
    blocks: sanitizeBlocks(src.blocks),
    meta: sanitizeMeta(src.meta),
  };
}

function sanitizeBlocks(input: unknown): Array<{ id: string; visible: boolean }> {
  const raw = Array.isArray(input) ? input : [];
  const seen = new Set<string>();
  const out: Array<{ id: string; visible: boolean }> = [];
  for (const item of raw) {
    const id = typeof item === "string" ? item : (item as { id?: unknown })?.id;
    if (typeof id !== "string" || !(REPORT_BLOCK_IDS as readonly string[]).includes(id) || seen.has(id)) continue;
    seen.add(id);
    const visible = typeof item === "object" && item !== null ? (item as { visible?: unknown }).visible !== false : true;
    out.push({ id, visible });
  }
  if (!out.length) return DEFAULT_REPORT_BLOCKS.map((b) => ({ ...b }));
  if (!out.some((b) => b.visible)) out[0].visible = true;
  return out;
}

function sanitizeMeta(input: unknown): ReportTemplateConfig["meta"] {
  if (!input || typeof input !== "object") return undefined;
  const m = input as Record<string, unknown>;
  const str = (value: unknown, max = 64): string | null => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
  const versionRaw = Number(m.version);
  return {
    drafted_by: str(m.drafted_by),
    drafted_at: str(m.drafted_at, 40),
    approved_by: str(m.approved_by),
    approved_at: str(m.approved_at, 40),
    version: Number.isInteger(versionRaw) && versionRaw > 0 ? Math.min(versionRaw, 999999) : 1,
  };
}

export async function getReportTemplate(db: D1Database): Promise<ReportTemplateConfig> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'report_template'")
    .first<{ value: string }>();
  if (!row) return structuredClone(DEFAULT_REPORT_TEMPLATE);
  try {
    return sanitizeReportTemplate(JSON.parse(row.value));
  } catch {
    return structuredClone(DEFAULT_REPORT_TEMPLATE);
  }
}

export async function saveReportTemplate(db: D1Database, config: ReportTemplateConfig, updatedBy: string): Promise<void> {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('report_template', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(config), updatedBy, new Date().toISOString()).run();
}

/** Isi placeholder {{kunci}} sederhana pada teks template report. */
export function fillTemplate(textValue: string, vars: Record<string, string>): string {
  return textValue.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

/** Label indikasi risiko dari prioritas/level risiko temuan. */
export function riskLabel(prioritas: string | null | undefined, riskLevel: string | null | undefined): "Tinggi" | "Menengah" | "Rendah" {
  const level = String(riskLevel || "").toLowerCase();
  if (level === "high") return "Tinggi";
  if (level === "medium") return "Menengah";
  if (level === "low") return "Rendah";
  const p = String(prioritas || "").toLowerCase();
  if (p === "tinggi") return "Tinggi";
  if (p === "rendah") return "Rendah";
  return "Menengah";
}

// --- Payload report tersimpan (draft/final) ---------------------------------

export type ReportActionPlanData = {
  id: string;
  text: string;
  pic_id: string | null;
  pic_jabatan: string;
  due_date: string;
  created_action_plan_id?: string | null;
};

export type ReportFindingData = {
  id: string;
  finding_id: string | null;
  judul: string;
  indikasi: string;
  kondisi: string;
  kriteria: string;
  kategori: string;
  faktor: string[];
  indikasi_risiko: string[];
  rekomendasi: string[];
  konfirmasi_nama: string;
  konfirmasi_jabatan: string;
  konfirmasi_isi: string;
  sub_temuan: Array<{ judul: string; isi: string }>;
  data_table: { headers: string[]; rows: string[][]; merges?: Array<{ r: number; c: number; rowspan: number; colspan: number }>; aligns?: string[]; widths?: number[] };
  sumber_data: string;
  sumber_foto: string;
  foto: string[];
  action_plans: ReportActionPlanData[];
};

export type ReportHeaderData = {
  nomor_laporan: string;
  audit_title: string;
  kota: string;
  tanggal: string;
  kepada: string;
  tembusan: string;
  dari: string;
  tanggal_pemeriksaan: string;
  periode: string;
  dasar: string;
  scope: string;
  tujuan: string;
  teknik: string;
  latar: string;
  overview: string;
  overview_table: string;
  sumber_data: string;
};

export type ReportPayload = { header: ReportHeaderData; findings: ReportFindingData[] };

export const MAX_REPORT_FINDINGS = 100;
export const MAX_REPORT_PLANS = 50;

const cleanStr = (value: unknown, max = 20000): string =>
  typeof value === "string" ? value.replace(/\u0000/g, "").slice(0, max) : "";

const cleanList = (value: unknown, maxItems = 50, maxLen = 2000): string[] => {
  const raw: unknown[] = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\r?\n/) : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/\u0000/g, "").trim().slice(0, maxLen);
    if (cleaned) out.push(cleaned);
    if (out.length >= maxItems) break;
  }
  return out;
};

const cleanId = (value: unknown): string => {
  const raw = typeof value === "string" ? value.trim() : "";
  return /^[0-9a-fA-F-]{20,64}$/.test(raw) ? raw : crypto.randomUUID();
};

const cleanNullableId = (value: unknown): string | null => {
  if (value === null || value === undefined || value === "") return null;
  const raw = String(value).trim();
  return /^[0-9a-fA-F-]{20,64}$/.test(raw) ? raw : null;
};

export const EMPTY_REPORT_HEADER: ReportHeaderData = {
  nomor_laporan: "", audit_title: "", kota: "", tanggal: "", kepada: "", tembusan: "", dari: "",
  tanggal_pemeriksaan: "", periode: "", dasar: "", scope: "", tujuan: "", teknik: "", latar: "",
  overview: "", overview_table: "", sumber_data: "",
};

export function sanitizeReportHeader(input: unknown): ReportHeaderData {
  const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const out = { ...EMPTY_REPORT_HEADER };
  for (const key of Object.keys(EMPTY_REPORT_HEADER) as Array<keyof ReportHeaderData>) {
    out[key] = cleanStr(src[key], key === "latar" || key === "overview" ? 20000 : 4000);
  }
  return out;
}

export function sanitizeReportFinding(input: unknown): ReportFindingData {
  const src = input && typeof input === "object" ? (input as Record<string, any>) : {};
  const table = src.data_table && typeof src.data_table === "object" ? src.data_table : {};
  const headers = cleanList(table.headers, 20, 120);
  const rowsRaw: unknown[] = Array.isArray(table.rows) ? table.rows : [];
  const rows: string[][] = [];
  for (const raw of rowsRaw) {
    if (!Array.isArray(raw)) continue;
    rows.push(raw.slice(0, 20).map((cell) => cleanStr(cell, 300)));
    if (rows.length >= 200) break;
  }
  const mergesRaw: unknown[] = Array.isArray(table.merges) ? table.merges : [];
  const merges: Array<{ r: number; c: number; rowspan: number; colspan: number }> = [];
  const tableWidth = Math.max(headers.length, ...rows.map((row) => row.length), 1);
  const overlaps = (a: { r: number; c: number; rowspan: number; colspan: number }) => merges.some((m) =>
    a.r <= m.r + m.rowspan - 1 && a.r + a.rowspan - 1 >= m.r &&
    a.c <= m.c + m.colspan - 1 && a.c + a.colspan - 1 >= m.c
  );
  for (const raw of mergesRaw) {
    if (!raw || typeof raw !== "object") continue;
    const m = raw as Record<string, unknown>;
    const r = Number(m.r); const c = Number(m.c); const rowspan = Number(m.rowspan); const colspan = Number(m.colspan);
    if (!Number.isInteger(r) || r < -1 || !Number.isInteger(c) || c < 0) continue;
    if (!Number.isInteger(rowspan) || rowspan < 1 || rowspan > 10 || !Number.isInteger(colspan) || colspan < 1 || colspan > 10) continue;
    if (c + colspan > tableWidth) continue;
    // Header hanya horizontal dan tidak masuk ke body.
    if (r === -1 && rowspan !== 1) continue;
    if (r >= 0 && (r >= rows.length || r + rowspan > rows.length)) continue;
    const candidate = { r, c, rowspan, colspan };
    if (overlaps(candidate)) continue;
    merges.push(candidate);
    if (merges.length >= 50) break;
  }
  const aligns = cleanList(table.aligns, 20, 10).filter((value) => ["left", "center", "right"].includes(value));
  const widths = (Array.isArray(table.widths) ? table.widths : [])
    .map((value: unknown) => Number(value))
    .filter((value: number) => Number.isFinite(value) && value >= 5 && value <= 100)
    .slice(0, 20);
  const subRaw: unknown[] = Array.isArray(src.sub_temuan) ? src.sub_temuan : [];
  const sub_temuan: Array<{ judul: string; isi: string }> = [];
  for (const raw of subRaw) {
    const item = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const judul = cleanStr(item.judul, 300);
    const isi = cleanStr(item.isi, 5000);
    if (judul || isi) sub_temuan.push({ judul, isi });
    if (sub_temuan.length >= 50) break;
  }
  const plansRaw: unknown[] = Array.isArray(src.action_plans) ? src.action_plans : [];
  const action_plans: ReportActionPlanData[] = [];
  for (const raw of plansRaw) {
    const plan = raw && typeof raw === "object" ? (raw as Record<string, any>) : {};
    const text = cleanStr(plan.text, 5000).trim();
    if (!text) continue;
    action_plans.push({
      id: cleanId(plan.id),
      text,
      pic_id: cleanNullableId(plan.pic_id),
      pic_jabatan: cleanStr(plan.pic_jabatan, 120),
      due_date: cleanStr(plan.due_date, 20),
      created_action_plan_id: cleanNullableId(plan.created_action_plan_id),
    });
    if (action_plans.length >= MAX_REPORT_PLANS) break;
  }
  return {
    id: cleanId(src.id),
    finding_id: cleanNullableId(src.finding_id),
    judul: cleanStr(src.judul, 300),
    indikasi: ["Tinggi", "Menengah", "Rendah"].includes(String(src.indikasi)) ? String(src.indikasi) : "Menengah",
    kondisi: cleanStr(src.kondisi),
    kriteria: cleanStr(src.kriteria),
    kategori: cleanStr(src.kategori, 120),
    faktor: cleanList(src.faktor),
    indikasi_risiko: cleanList(src.indikasi_risiko),
    rekomendasi: cleanList(src.rekomendasi),
    konfirmasi_nama: cleanStr(src.konfirmasi_nama, 120),
    konfirmasi_jabatan: cleanStr(src.konfirmasi_jabatan, 120),
    konfirmasi_isi: cleanStr(src.konfirmasi_isi),
    sub_temuan,
    data_table: { headers, rows, merges, aligns, widths },
    sumber_data: cleanStr(src.sumber_data, 2000),
    sumber_foto: cleanStr(src.sumber_foto, 2000),
    foto: cleanList(src.foto, 10, 2000),
    action_plans,
  };
}

export function sanitizeReportPayload(input: unknown): ReportPayload {
  const src = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const findingsRaw: unknown[] = Array.isArray(src.findings) ? src.findings : [];
  const findings: ReportFindingData[] = [];
  for (const raw of findingsRaw) {
    findings.push(sanitizeReportFinding(raw));
    if (findings.length >= MAX_REPORT_FINDINGS) break;
  }
  return { header: sanitizeReportHeader(src.header), findings };
}

const ID_MONTHS_SHORT_BUILDER = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export function formatTargetShort(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? "").trim());
  if (!m) return String(iso ?? "").trim();
  return `${Number(m[3])} ${ID_MONTHS_SHORT_BUILDER[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

type TipTapNode = Record<string, unknown>;
function ttText(text: string): TipTapNode { return { type: "text", text }; }
function ttPara(text: string): TipTapNode { return { type: "paragraph", content: text ? [ttText(text)] : [] }; }
function ttHeading(level: number, text: string): TipTapNode { return { type: "heading", attrs: { level }, content: text ? [ttText(text)] : [] }; }
function ttCell(text: string, header = false): TipTapNode { return { type: header ? "tableHeader" : "tableCell", content: [ttPara(text)] }; }
function ttRow(cells: string[], header = false): TipTapNode { return { type: "tableRow", content: cells.map((c) => ttCell(c, header)) }; }
function ttTable(rows: TipTapNode[]): TipTapNode { return { type: "table", content: rows }; }
function splitPayloadItems(items: string[]): string[] {
  return items.flatMap((it) => String(it ?? "").split(/\r?\n/).map((x) => x.trim().replace(/^[-\u2022]\s*/, "")).filter(Boolean));
}

/**
 * Tanam dokumen TipTap awal dari header+temuan payload saat laporan dibuat.
 * Struktur mengikuti template editor terbaru (heading per bagian + tabel
 * Action Plan) agar panel draft dapat mendeteksinya langsung.
 */
export function buildTipTapDocFromPayload(payload: ReportPayload, picNames: Map<string, string> = new Map()): unknown {
  const h = payload.header;
  const content: TipTapNode[] = [];
  content.push(ttHeading(1, "LAPORAN HASIL AUDIT"));
  content.push({ type: "paragraph", attrs: { textAlign: "center" }, content: [ttText("INTERNAL USE ONLY")] });
  const infoRows: Array<[string, string]> = [
    ["Judul Audit", h.audit_title], ["No. Dokumen", h.nomor_laporan], ["Periode Audit", h.periode],
    ["Tanggal Pemeriksaan", h.tanggal_pemeriksaan], ["Tanggal Report", h.tanggal], ["Auditor", h.dari],
  ];
  const infoBody = infoRows.filter(([, v]) => String(v ?? "").trim()).map(([k, v]) => ({ type: "tableRow", content: [ttCell(k, true), ttCell(String(v))] }));
  if (infoBody.length) content.push(ttTable(infoBody));
  const narratives: Array<[string, string]> = [
    ["Dasar Pemeriksaan", h.dasar], ["Ruang Lingkup", h.scope], ["Tujuan Pemeriksaan", h.tujuan],
    ["Teknik Pemeriksaan", h.teknik], ["Latar Belakang", h.latar], ["Overview", h.overview], ["Sumber Data", h.sumber_data],
  ];
  for (const [title, value] of narratives) {
    const lines = splitPayloadItems([value ?? ""]);
    if (!lines.length) continue;
    content.push(ttHeading(2, title));
    for (const line of lines) content.push(ttPara(line));
  }
  const findings: Array<ReportFindingData | null> = payload.findings.length ? payload.findings : [null];
  findings.forEach((finding, fi) => {
    const sectionBase = fi * 6;
    content.push(ttHeading(2, `${sectionBase + 1}. Temuan Audit`));
    content.push(ttPara(finding ? (finding.kondisi || finding.judul || "[Uraian temuan audit]") : "[Uraian temuan audit]"));
    if (finding?.kategori?.trim()) content.push(ttPara(`Kategori: ${finding.kategori.trim()}`));
    content.push(ttHeading(2, `${sectionBase + 2}. Faktor Penyebab`));
    const causes = finding ? splitPayloadItems(finding.faktor) : [];
    if (causes.length) causes.forEach((c) => content.push(ttPara(c))); else content.push(ttPara("[Faktor penyebab]"));
    content.push(ttHeading(2, `${sectionBase + 3}. Indikasi Risiko`));
    const impacts = finding ? splitPayloadItems(finding.indikasi_risiko) : [];
    if (impacts.length) impacts.forEach((c) => content.push(ttPara(c))); else content.push(ttPara("[Indikasi risiko]"));
    if (finding && ["Tinggi", "Menengah", "Rendah"].includes(finding.indikasi)) content.push(ttPara(`Risiko: ${finding.indikasi}`));
    content.push(ttHeading(2, `${sectionBase + 4}. Rekomendasi`));
    const recs = finding ? splitPayloadItems(finding.rekomendasi) : [];
    if (recs.length) recs.forEach((c) => content.push(ttPara(c))); else content.push(ttPara("[Rekomendasi]"));
    content.push(ttHeading(2, `${sectionBase + 5}. Tanggapan Manajemen`));
    content.push(ttPara(finding?.konfirmasi_isi?.trim() || "[Tanggapan manajemen]"));
    content.push(ttHeading(2, `${sectionBase + 6}. Action Plan`));
    const plans = finding?.action_plans ?? [];
    const rows: TipTapNode[] = [ttRow(["No", "Tindakan", "PIC", "Target Selesai", "Status"], true)];
    if (plans.length) {
      plans.forEach((plan, pi) => rows.push(ttRow([
        String(pi + 1), plan.text, plan.pic_id ? (picNames.get(plan.pic_id) ?? "") : "",
        plan.due_date ? formatTargetShort(plan.due_date) : "", "Belum Mulai",
      ])));
    } else {
      rows.push(ttRow(["1", "[Tindakan]", "[PIC]", "[Target selesai]", "[Status]"]));
    }
    content.push(ttTable(rows));
  });
  content.push(ttTable([ttRow(["Disusun oleh", "Diketahui oleh"], true), ttRow(["[Nama Auditor]", "[Nama Penyetuju]"])]));
  return { type: "doc", content };
}

/** Representasi tetap untuk hash dokumen final (urutan kunci stabil). */
export function reportPayloadHashInput(payload: ReportPayload): string {
  const header = payload.header;
  return JSON.stringify({
    header: {
      nomor_laporan: header.nomor_laporan, audit_title: header.audit_title, kota: header.kota,
      tanggal: header.tanggal, kepada: header.kepada, tembusan: header.tembusan, dari: header.dari,
      tanggal_pemeriksaan: header.tanggal_pemeriksaan, periode: header.periode, dasar: header.dasar,
      scope: header.scope, tujuan: header.tujuan, teknik: header.teknik, latar: header.latar,
      overview: header.overview, overview_table: header.overview_table, sumber_data: header.sumber_data,
    },
    findings: payload.findings.map((f) => ({
      id: f.id, finding_id: f.finding_id, judul: f.judul, indikasi: f.indikasi, kondisi: f.kondisi,
      kriteria: f.kriteria, kategori: f.kategori, faktor: f.faktor, indikasi_risiko: f.indikasi_risiko, rekomendasi: f.rekomendasi,
      konfirmasi_nama: f.konfirmasi_nama, konfirmasi_jabatan: f.konfirmasi_jabatan, konfirmasi_isi: f.konfirmasi_isi,
      sub_temuan: f.sub_temuan, data_table: f.data_table, sumber_data: f.sumber_data, foto: f.foto,
      action_plans: f.action_plans.map((p) => ({ id: p.id, text: p.text, pic_id: p.pic_id, pic_jabatan: p.pic_jabatan, due_date: p.due_date })),
    })),
  });
}

const BULAN_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** Tanggal Indonesia: 14 November 2026 (dari YYYY-MM-DD atau ISO). */
export function formatTanggalId(value: string | null | undefined): string {
  if (!value) return "-";
  const datePart = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return String(value);
  const [, y, m, d] = match;
  const month = BULAN_ID[Number(m) - 1] ?? m;
  return `${Number(d)} ${month} ${y}`;
}
