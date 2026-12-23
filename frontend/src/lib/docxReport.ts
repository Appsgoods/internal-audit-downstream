import JSZip from "jszip";

// Parser Laporan Audit Word (.docx) di browser: JSZip + XML WordprocessingML.
// Tidak ada layanan AI/eksternal, tidak ada parsing .docx di Worker.

export const DOCX_PARSER_VERSION = "1.0.0";

// Semua label parser dikumpulkan di sini (mudah diubah & diuji).
export const DOCX_LABELS = {
  findingsStart: ["HASIL PEMERIKSAAN", "HASIL PEMERIKSAAN AUDIT"],
  appendix: /^(LAMPIRAN|ATTACHMENT)\b/i,
  closing: /^(Demikian|Tanda tangan|Jakarta|Bandung|Surabaya|Medan|Makassar|Semarang|Yogyakarta)\b/i,
  riskSuffix: /\(?\s*Indikasi\s+Risiko\s*[:：]\s*(Tinggi|Menengah|Rendah|High|Medium|Low)?\s*\)?\s*$/i,
  cause: /^(Faktor\s+Penyebab|Penyebab|Akar\s+Masalah)\s*[:：]?/i,
  indication: /^Indikasi\s+Risiko\s*[:：]?/i,
  recommendation: /^(Rekomendasi(?:\s+Internal\s+Audit)?|Saran\s+Perbaikan)\s*[:：]?/i,
  actionPlan: /^Action\s+Plan(?:\s+Management)?\s*[:：]?/i,
  criteria: /^(Idealnya|Kriteria|Standar\s+yang\s+berlaku)\b/i,
  metadata: {
    nomor: /No\.?\s*(AR|Laporan|Temuan)\s*[:：]?\s*(.+)/i,
    tanggal: /Tanggal\s+Pemeriksaan\s*[:：]?\s*(.+)/i,
    periode: /Periode\s+Pemeriksaan\s*[:：]?\s*(.+)/i,
    tim: /Tim\s+Pemeriksa\s*[:：]?\s*(.+)/i,
    pt: /^(PT|CV|Koperasi|Perusahaan)\b/i,
    plant: /^(Plant|Unit|Cabang|Area)\s*[:：]?\s*(.+)/im,
  },
  sections: {
    dasar: /^DASAR\s+PEMERIKSAAN/i,
    scope: /^SCOPE\s+PEMERIKSAAN|^RUANG\s+LINGKUP/i,
    tujuan: /^TUJUAN\s+PEMERIKSAAN/i,
    teknik: /^TEKNIK\s+PEMERIKSAAN/i,
    latar: /^LATAR\s+BELAKANG/i,
  },
} as const;

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MAX_ZIP_ENTRIES = 2000;
const MAX_DOCUMENT_XML_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_BLOCKS = 20000;
const MAX_MEDIA_FILES = 200;

export type DocxRisk = "Tinggi" | "Menengah" | "Rendah" | "";

export type DocxBlock =
  | { type: "paragraph"; text: string; style: string; numId: string | null }
  | { type: "table"; rows: string[][] };

export type DocxActionPlan = {
  id: string;
  text: string;
  picText: string;
  dueDate: string;
  dueDateRaw: string;
};

export type DocxFinding = {
  id: string;
  title: string;
  risk: DocxRisk;
  riskRaw: string;
  condition: string;
  cause: string;
  indication: string;
  criteria: string;
  recommendation: string;
  actionPlans: DocxActionPlan[];
  extraBlocks: Array<{ type: "table"; rows: string[][] } | { type: "text"; text: string }>;
  warnings: string[];
};

export type DocxMetadata = {
  nomorLaporan: string;
  judul: string;
  pt: string;
  plant: string;
  tim: string[];
  tanggalPemeriksaan: string;
  periode: string;
  dasar: string;
  scope: string;
  tujuan: string;
  teknik: string;
  latar: string;
};

export type ParsedDocxReport = {
  metadata: DocxMetadata;
  findings: DocxFinding[];
  warnings: string[];
  stats: { paragraphs: number; tables: number; images: number; blocks: number };
  parserVersion: string;
  fileName: string;
  fileSize: number;
};

type DomParserCtor = new () => { parseFromString: (source: string, type: string) => any };

export type ParseDocxOptions = {
  fileName?: string;
  fileSize?: number;
  domParser?: DomParserCtor;
};

export function isDocxFileName(name: string): boolean {
  return /\.docx$/i.test(String(name ?? "").trim());
}

export function hasZipSignature(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

const MONTHS_ID: Record<string, number> = {
  januari: 1, februari: 2, maret: 3, april: 4, mei: 5, juni: 6, juli: 7,
  agustus: 8, september: 9, oktober: 10, november: 11, desember: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, agu: 8, aug: 8,
  sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function validIsoDate(year: number, month: number, day: number): string {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return "";
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return "";
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Parse tanggal Indonesia/numerik tanpa mengarang tanggal. */
export function parseIndonesianDate(value: string | null | undefined): string {
  const text = String(value ?? "").toLowerCase().replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return "";
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) return validIsoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const numeric = /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})\b/.exec(text);
  if (numeric) {
    let year = Number(numeric[3]);
    if (year < 100) year += 2000;
    return validIsoDate(year, Number(numeric[2]), Number(numeric[1]));
  }
  const named = /\b(\d{1,2})\s+([a-z]+)\s+(\d{4})\b/.exec(text);
  if (named && MONTHS_ID[named[2]]) return validIsoDate(Number(named[3]), MONTHS_ID[named[2]], Number(named[1]));
  return "";
}

function normalizeText(value: string | null | undefined): string {
  return String(value ?? "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

function childElements(node: any, localName: string): any[] {
  const out: any[] = [];
  const children = node?.childNodes ?? [];
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    if (child?.nodeType === 1 && (child.localName === localName || child.nodeName === `w:${localName}`)) out.push(child);
  }
  return out;
}

function attrNs(node: any, name: string): string {
  if (!node?.getAttributeNS) return "";
  return node.getAttributeNS(W_NS, name) || node.getAttribute(`w:${name}`) || "";
}

function paragraphText(paragraph: any): string {
  let out = "";
  const walk = (node: any) => {
    const children = node?.childNodes ?? [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child?.nodeType !== 1) continue;
      const local = child.localName || String(child.nodeName).replace(/^w:/, "");
      if (local === "t") out += child.textContent ?? "";
      else if (local === "tab") out += " ";
      else if (local === "br" || local === "cr") out += "\n";
      else if (local === "pPr" || local === "rPr" || local === "tbl") { /* metadata / tabel bersarang */ }
      else walk(child);
    }
  };
  walk(paragraph);
  return normalizeText(out);
}

function cellText(cell: any): string {
  const parts: string[] = [];
  const paragraphs = childElements(cell, "p");
  for (const p of paragraphs) {
    const text = paragraphText(p);
    if (text) parts.push(text);
  }
  const nestedTables = childElements(cell, "tbl");
  for (const tbl of nestedTables) {
    const rows = tableRows(tbl);
    if (rows.length) parts.push(rows.map((row) => row.join(" | ")).join("\n"));
  }
  return normalizeText(parts.join("\n"));
}

function tableRows(table: any): string[][] {
  const rows: string[][] = [];
  for (const tr of childElements(table, "tr")) {
    const cells = childElements(tr, "tc").map(cellText);
    rows.push(cells);
    if (rows.length >= 500) break;
  }
  return rows;
}

function blocksFromDocument(documentXml: string, DomParser: DomParserCtor): DocxBlock[] {
  const doc = new DomParser().parseFromString(documentXml, "application/xml");
  const body = doc?.getElementsByTagNameNS
    ? doc.getElementsByTagNameNS(W_NS, "body")[0]
    : doc?.getElementsByTagName?.("w:body")?.[0];
  if (!body) throw new Error("Struktur dokumen Word tidak ditemukan (word/document.xml)");
  const blocks: DocxBlock[] = [];
  const children = body.childNodes ?? [];
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node?.nodeType !== 1) continue;
    const local = node.localName || String(node.nodeName).replace(/^w:/, "");
    if (local === "p") {
      const styleNode = childElements(childElements(node, "pPr")[0], "pStyle")[0];
      const numPr = childElements(childElements(node, "pPr")[0], "numPr")[0];
      const numIdNode = childElements(numPr, "numId")[0];
      blocks.push({
        type: "paragraph",
        text: paragraphText(node),
        style: attrNs(styleNode, "val"),
        numId: attrNs(numIdNode, "val") || null,
      });
    } else if (local === "tbl") {
      const rows = tableRows(node);
      if (rows.length) blocks.push({ type: "table", rows });
    }
    if (blocks.length >= MAX_BLOCKS) break;
  }
  return blocks;
}

function isFindingsStart(text: string): boolean {
  const upper = text.toUpperCase().replace(/\s+/g, " ").trim();
  return DOCX_LABELS.findingsStart.some((label) => upper === label || upper.startsWith(`${label} `));
}

function isAppendix(text: string): boolean {
  return DOCX_LABELS.appendix.test(text.trim());
}

function isClosing(text: string): boolean {
  const trimmed = text.trim();
  return DOCX_LABELS.closing.test(trimmed) && trimmed.length < 160;
}

function riskFromRaw(raw: string): DocxRisk {
  const value = raw.trim().toLowerCase();
  if (!value) return "";
  if (value === "tinggi" || value === "high") return "Tinggi";
  if (value === "menengah" || value === "medium" || value === "sedang") return "Menengah";
  if (value === "rendah" || value === "low") return "Rendah";
  return "";
}

function stripListPrefix(value: string): string {
  return value.replace(/^\s*(?:[a-z]|\d{1,2})[.)]\s+/i, "").trim();
}

/** Pecah sel Action Plan menjadi beberapa baris plan. */
export function splitActionPlanText(value: string): string[] {
  const text = String(value ?? "").trim();
  if (!text) return [];
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length > 1) return lines.map(stripListPrefix).filter(Boolean);
  const parts = text.split(/\s+(?=(?:[a-z]|\d{1,2})[.)]\s+)/i).map(stripListPrefix).filter(Boolean);
  return parts.length > 1 ? parts : [stripListPrefix(text)].filter(Boolean);
}

function sectionValue(paragraphs: string[], label: RegExp, stopLabels: RegExp[]): string {
  const index = paragraphs.findIndex((text) => label.test(text.trim()));
  if (index < 0) return "";
  const collected: string[] = [];
  for (let i = index + 1; i < paragraphs.length; i++) {
    const text = paragraphs[i].trim();
    if (!text) continue;
    if (stopLabels.some((rx) => rx.test(text))) break;
    if (isFindingsStart(text) || isAppendix(text)) break;
    collected.push(text.replace(label, "").trim());
  }
  return normalizeText(collected.join("\n"));
}

function extractMetadata(blocks: DocxBlock[]): DocxMetadata {
  const paragraphs = blocks.filter((b): b is Extract<DocxBlock, { type: "paragraph" }> => b.type === "paragraph").map((b) => b.text).filter(Boolean);
  const joined = paragraphs.join("\n");
  const meta = DOCX_LABELS.metadata;
  const riskLabels = [DOCX_LABELS.sections.dasar, DOCX_LABELS.sections.scope, DOCX_LABELS.sections.tujuan, DOCX_LABELS.sections.teknik, DOCX_LABELS.sections.latar];
  const nomorMatch = meta.nomor.exec(joined);
  const tanggalMatch = meta.tanggal.exec(joined);
  const periodeMatch = meta.periode.exec(joined);
  const timMatch = meta.tim.exec(joined);
  const plantMatch = meta.plant.exec(joined);
  const ptLine = paragraphs.find((text) => meta.pt.test(text.trim()) && text.length < 160) ?? "";
  const auditIndex = paragraphs.findIndex((text) => /^AUDIT\s+REPORT$/i.test(text.trim()));
  let judul = "";
  if (auditIndex >= 0) {
    for (let i = auditIndex + 1; i < Math.min(paragraphs.length, auditIndex + 8); i++) {
      const text = paragraphs[i].trim();
      if (!text || meta.pt.test(text) || meta.nomor.test(text) || meta.tanggal.test(text) || meta.periode.test(text) || meta.tim.test(text)) continue;
      judul = text.slice(0, 250);
      break;
    }
  }
  const timRaw = timMatch?.[1] ?? "";
  const tim = timRaw
    ? timRaw.split(/[,;&]|\s+dan\s+/i).map((n) => n.trim()).filter(Boolean).slice(0, 20)
    : [];
  return {
    nomorLaporan: (nomorMatch?.[2] ?? "").trim().slice(0, 100),
    judul,
    pt: ptLine.trim(),
    plant: (plantMatch?.[2] ?? "").trim(),
    tim,
    tanggalPemeriksaan: parseIndonesianDate(tanggalMatch?.[1] ?? ""),
    periode: (periodeMatch?.[1] ?? "").trim().slice(0, 50),
    dasar: sectionValue(paragraphs, DOCX_LABELS.sections.dasar, riskLabels),
    scope: sectionValue(paragraphs, DOCX_LABELS.sections.scope, riskLabels),
    tujuan: sectionValue(paragraphs, DOCX_LABELS.sections.tujuan, riskLabels),
    teknik: sectionValue(paragraphs, DOCX_LABELS.sections.teknik, riskLabels),
    latar: sectionValue(paragraphs, DOCX_LABELS.sections.latar, riskLabels),
  };
}

function findingTitle(text: string): { title: string; riskRaw: string } | null {
  const match = DOCX_LABELS.riskSuffix.exec(text);
  if (!match) return null;
  const riskRaw = (match[1] ?? "").trim();
  const title = text.slice(0, match.index).replace(/[\s.;:-]+$/, "").trim();
  return { title: title.slice(0, 250), riskRaw };
}

function blockText(block: DocxBlock): string {
  return block.type === "paragraph" ? block.text : block.rows.map((row) => row.join(" | ")).join("\n");
}

function parseFinding(id: string, title: string, riskRaw: string, segment: DocxBlock[]): DocxFinding {
  const warnings: string[] = [];
  const risk = riskFromRaw(riskRaw);
  if (!risk) warnings.push(`Indikasi risiko "${riskRaw || "(kosong)"}" belum dipilih.`);
  const indexed = segment.map((block, index) => ({ block, index }));
  const findLabel = (rx: RegExp) => indexed.find((item) => item.block.type === "paragraph" && rx.test(item.block.text.trim()))?.index ?? -1;
  const causeIdx = findLabel(DOCX_LABELS.cause);
  const indicationIdx = findLabel(DOCX_LABELS.indication);
  const recommendationIdx = findLabel(DOCX_LABELS.recommendation);
  const actionIdx = findLabel(DOCX_LABELS.actionPlan);
  const criteriaIdx = findLabel(DOCX_LABELS.criteria);
  const labelIndexes = [causeIdx, indicationIdx, recommendationIdx, actionIdx, criteriaIdx].filter((i) => i >= 0);
  const firstLabel = labelIndexes.length ? Math.min(...labelIndexes) : segment.length;

  const textBetween = (start: number, end: number): string[] => {
    if (start < 0) return [];
    const limit = end > start ? end : segment.length;
    const out: string[] = [];
    for (let i = start + 1; i < limit; i++) {
      const block = segment[i];
      if (block.type === "paragraph" && block.text) out.push(block.text);
    }
    return out;
  };
  const nextAfter = (idx: number) => labelIndexes.filter((i) => i > idx).sort((a, b) => a - b)[0] ?? segment.length;

  const conditionParts: string[] = [];
  const extraBlocks: DocxFinding["extraBlocks"] = [];
  for (let i = 0; i < firstLabel; i++) {
    const block = segment[i];
    if (block.type === "paragraph") { if (block.text) conditionParts.push(block.text); }
    else extraBlocks.push({ type: "table", rows: block.rows });
  }
  const cause = normalizeText(textBetween(causeIdx, nextAfter(causeIdx)).join("\n"));
  const indication = normalizeText(textBetween(indicationIdx, nextAfter(indicationIdx)).join("\n"));
  const recommendation = normalizeText(textBetween(recommendationIdx, nextAfter(recommendationIdx)).join("\n"));
  let criteria = normalizeText(textBetween(criteriaIdx, nextAfter(criteriaIdx)).join("\n"));
  if (!criteria) {
    criteria = normalizeText(segment.filter((b) => b.type === "paragraph" && DOCX_LABELS.criteria.test((b as { text: string }).text.trim())).map((b) => blockText(b)).join("\n"));
  }

  // Tabel Action Plan dikenali dari header Action Plan + PIC + Due Date.
  const actionPlans: DocxActionPlan[] = [];
  const actionStart = actionIdx >= 0 ? actionIdx : 0;
  for (let i = actionStart; i < segment.length; i++) {
    const block = segment[i];
    if (block.type !== "table") continue;
    const header = (block.rows[0] ?? []).map((h) => h.toLowerCase());
    const actionCol = header.findIndex((h) => h.includes("action plan") || h.includes("tindakan"));
    const picCol = header.findIndex((h) => h === "pic" || h.includes("penanggung"));
    const dueCol = header.findIndex((h) => h.includes("due date") || h.includes("target"));
    if (actionCol < 0 || (picCol < 0 && dueCol < 0)) continue;
    for (const row of block.rows.slice(1)) {
      const plans = splitActionPlanText(row[actionCol] ?? "");
      const picText = picCol >= 0 ? (row[picCol] ?? "").trim() : "";
      const dueRaw = dueCol >= 0 ? (row[dueCol] ?? "").trim() : "";
      const dueDate = parseIndonesianDate(dueRaw);
      if (dueRaw && !dueDate) warnings.push(`Due date "${dueRaw}" tidak terbaca.`);
      if (!dueRaw) warnings.push("Due date action plan kosong.");
      if (!plans.length) continue;
      for (const plan of plans) actionPlans.push({ id: crypto.randomUUID(), text: plan, picText, dueDate, dueDateRaw: dueRaw });
    }
    extraBlocks.push({ type: "table", rows: block.rows });
  }
  if (!actionPlans.length) warnings.push("Action plan tidak ditemukan / belum lengkap.");
  if (actionPlans.some((plan) => !plan.picText)) warnings.push("PIC action plan kosong.");
  if (actionPlans.some((plan) => !plan.dueDate)) warnings.push("Sebagian due date action plan kosong/tidak terbaca.");

  return {
    id,
    title: title || "Temuan tanpa judul",
    risk,
    riskRaw,
    condition: normalizeText(conditionParts.join("\n")),
    cause,
    indication,
    criteria,
    recommendation,
    actionPlans,
    extraBlocks,
    warnings: [...new Set(warnings)],
  };
}

/**
 * Parse file .docx menjadi metadata + daftar temuan.
 * @param input bytes file
 * @param options fileName/fileSize/domParser (untuk test Node)
 */
export async function parseDocxReport(
  input: ArrayBuffer | Uint8Array,
  options: ParseDocxOptions = {}
): Promise<ParsedDocxReport> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const fileName = options.fileName ?? "";
  const fileSize = options.fileSize ?? bytes.byteLength;
  if (fileName && !isDocxFileName(fileName)) throw new Error("Hanya file .docx yang didukung.");
  if (!hasZipSignature(bytes)) throw new Error("File bukan .docx yang valid (signature ZIP tidak cocok).");
  const DomParser = options.domParser ?? (globalThis as unknown as { DOMParser?: DomParserCtor }).DOMParser;
  if (!DomParser) throw new Error("Parser XML tidak tersedia di lingkungan ini.");

  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.keys(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) throw new Error(`File .docx terlalu kompleks (${entries.length} entri, maks ${MAX_ZIP_ENTRIES}).`);
  if (!zip.files["[Content_Types].xml"] || !zip.files["word/document.xml"]) {
    throw new Error("Struktur dokumen Word tidak ditemukan di dalam file.");
  }
  let totalUncompressed = 0;
  for (const name of entries) {
    const data = (zip.files[name] as unknown as { _data?: { uncompressedSize?: number } })?._data;
    if (data?.uncompressedSize) totalUncompressed += data.uncompressedSize;
  }
  if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) throw new Error("Ukuran hasil ekstrak .docx melebihi batas aman (potensi zip bomb).");
  const documentXml = await zip.files["word/document.xml"].async("string");
  if (documentXml.length > MAX_DOCUMENT_XML_BYTES) throw new Error("Isi dokumen Word terlalu besar untuk diproses.");
  const images = entries.filter((name) => /^word\/media\//i.test(name) && !zip.files[name].dir);
  if (images.length > MAX_MEDIA_FILES) throw new Error(`Terlalu banyak gambar di Word (${images.length}).`);

  const blocks = blocksFromDocument(documentXml, DomParser);
  const paragraphs = blocks.filter((b) => b.type === "paragraph").length;
  const tables = blocks.filter((b) => b.type === "table").length;
  const warnings: string[] = [];
  if (images.length) {
    warnings.push(`${images.length} gambar ditemukan. Gambar tetap aman di file .docx asli; pemetaan gambar ke temuan belum otomatis.`);
  }
  const metadata = extractMetadata(blocks);
  for (const [key, label] of [
    ["nomorLaporan", "Nomor laporan/No. AR"], ["judul", "Judul laporan"], ["pt", "PT"],
    ["tanggalPemeriksaan", "Tanggal pemeriksaan"], ["periode", "Periode pemeriksaan"],
  ] as const) {
    if (!metadata[key]) warnings.push(`${label} tidak ditemukan di Word — lengkapi di preview.`);
  }
  if (!metadata.tim.length) warnings.push("Tim pemeriksa tidak ditemukan di Word.");

  const startIndex = blocks.findIndex((b) => b.type === "paragraph" && isFindingsStart(b.text));
  if (startIndex < 0) {
    warnings.push("Bagian HASIL PEMERIKSAAN tidak ditemukan; tidak ada temuan yang diambil.");
    return { metadata, findings: [], warnings, stats: { paragraphs, tables, images: images.length, blocks: blocks.length }, parserVersion: DOCX_PARSER_VERSION, fileName, fileSize };
  }
  let endIndex = blocks.length;
  for (let i = startIndex + 1; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type === "paragraph" && (isAppendix(block.text) || isClosing(block.text))) { endIndex = i; break; }
  }
  const region = blocks.slice(startIndex + 1, endIndex);
  const starts: Array<{ index: number; title: string; riskRaw: string }> = [];
  region.forEach((block, index) => {
    if (block.type !== "paragraph") return;
    const parsed = findingTitle(block.text);
    if (parsed) starts.push({ index, ...parsed });
  });
  const findings: DocxFinding[] = [];
  starts.forEach((start, idx) => {
    const nextIndex = starts[idx + 1]?.index ?? region.length;
    findings.push(parseFinding(
      crypto.randomUUID(),
      start.title || `Temuan ${idx + 1}`,
      start.riskRaw,
      region.slice(start.index + 1, nextIndex)
    ));
  });
  if (!findings.length) warnings.push("Tidak ada temuan berformat (Indikasi Risiko) yang dikenali pada bagian HASIL PEMERIKSAAN.");
  for (const finding of findings) {
    for (const warn of finding.warnings) warnings.push(`${finding.title}: ${warn}`);
  }
  return {
    metadata,
    findings,
    warnings: [...new Set(warnings)],
    stats: { paragraphs, tables, images: images.length, blocks: blocks.length },
    parserVersion: DOCX_PARSER_VERSION,
    fileName,
    fileSize,
  };
}
