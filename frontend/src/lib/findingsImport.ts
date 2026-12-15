import * as XLSX from "xlsx";
import { saveBlob } from "./api";

// Helper frontend untuk halaman Import Temuan (Langkah 2 frontend).
// Deteksi header & pemetaan kolom meniru logika backend
// (backend/src/lib/findings-import.ts) agar preview sesuai dengan yang
// akan diterima server; server tetap otoritatif saat import.

export type RawCell = string | number | Date | boolean | null | undefined;

export interface ImportFieldDef {
  field: string;
  excelLabel: string;
  dbColumn: string;
  required: boolean;
}

// Urutan sesuai spek pemetaan backend.
export const IMPORT_FIELD_DEFS: ImportFieldDef[] = [
  { field: "report_number", excelLabel: "No. Laporan", dbColumn: "findings.no_laporan", required: true },
  { field: "order", excelLabel: "Urutan", dbColumn: "findings.urutan", required: false },
  { field: "entity", excelLabel: "Nama PT", dbColumn: "findings.nama_pt", required: false },
  { field: "title", excelLabel: "Judul", dbColumn: "findings.judul", required: true },
  { field: "cause", excelLabel: "Penyebab", dbColumn: "findings.faktor_penyebab", required: false },
  { field: "impact", excelLabel: "Dampak", dbColumn: "findings.indikasi_risiko", required: false },
  { field: "risk_level", excelLabel: "Resiko (H/M/L)", dbColumn: "findings.risk_level", required: true },
  { field: "amount", excelLabel: "Nilai", dbColumn: "findings.nilai_temuan", required: false },
  { field: "recommendation", excelLabel: "Rekomendasi", dbColumn: "findings.rekomendasi", required: false },
  { field: "due_date", excelLabel: "Due Date", dbColumn: "action_plans.target_tanggal", required: true },
  { field: "follow_up_status", excelLabel: "IA Follow Up", dbColumn: "findings.follow_up_status", required: false },
  { field: "department", excelLabel: "Departemen", dbColumn: "findings.department", required: false },
  { field: "pic", excelLabel: "PIC", dbColumn: "findings.pic_name", required: false },
  { field: "management_response", excelLabel: "Respond Update", dbColumn: "findings.management_response", required: false },
  { field: "done_date", excelLabel: "Tanggal Done", dbColumn: "findings.done_date", required: false },
  { field: "audit_date", excelLabel: "Tanggal", dbColumn: "findings.tanggal_audit", required: false },
];

export type ColumnMap = Record<string, number>;

export function normalizeHeaderKey(value: RawCell): string {
  if (value == null || value instanceof Date) return "";
  return String(value).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function normalizeLooseText(value: RawCell): string {
  if (value == null || value instanceof Date) return "";
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cellText(value: RawCell): string {
  if (value == null) return "";
  if (value instanceof Date) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, "0");
    const day = String(value.getUTCDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "";
    return String(value);
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value).trim();
}

export function findHeaderRow(rows: RawCell[][]): number {
  for (let i = 0; i < rows.length; i++) {
    for (const cell of rows[i] ?? []) {
      if (normalizeLooseText(cell).includes("judul temuan audit")) return i;
    }
  }
  return -1;
}

const MARKER_KEY = normalizeHeaderKey("No. dan Judul Temuan Audit");

function fieldMatches(field: string, key: string, loose: string): boolean {
  switch (field) {
    case "report_number":
      return key.includes("nolaporan") || key.includes("nomorlaporan");
    case "order":
      return key.includes("urutan") || key.includes("nourut");
    case "entity":
      return key.includes("namapt") || key === "pt" || loose === "pt" || key.includes("entitas") || key.includes("perusahaan");
    case "title":
      return key !== MARKER_KEY && key.includes("judul");
    case "cause":
      return key.includes("penyebab");
    case "impact":
      return key.includes("dampak");
    case "risk_level":
      return key.includes("resiko") || key.includes("risiko");
    case "amount":
      return key.includes("nilai");
    case "recommendation":
      return key.includes("rekomendasi");
    case "due_date":
      return key.includes("duedate") || key.includes("jatuhtempo");
    case "follow_up_status":
      return key.includes("followup");
    case "department":
      return key.includes("departemen") || key.includes("department");
    case "pic":
      return key === "pic" || loose.split(" ").includes("pic") || key.includes("namapic") || key.includes("picname");
    case "management_response":
      return (
        key.includes("respondupdate") ||
        key.includes("responupdate") ||
        key.includes("managementresponse") ||
        key.includes("tanggapan") ||
        key.includes("respond") ||
        key === "respon" ||
        key.includes("response")
      );
    case "done_date":
      return (
        key.includes("tanggaldone") ||
        key.includes("tgldone") ||
        key.includes("donedate") ||
        (key.includes("done") && (key.includes("tanggal") || key.includes("tgl")))
      );
    case "audit_date":
      return key.includes("tanggal") || key.includes("tgl");
    default:
      return false;
  }
}

const CLAIM_ORDER = [
  "done_date",
  "due_date",
  "report_number",
  "management_response",
  "follow_up_status",
  "risk_level",
  "amount",
  "recommendation",
  "cause",
  "impact",
  "department",
  "pic",
  "entity",
  "order",
  "audit_date",
  "title",
];

export function buildColumnMap(headerRows: RawCell[][]): ColumnMap {
  const keyed = headerRows.map((row) =>
    (row ?? []).map((cell, index) => ({ index, key: normalizeHeaderKey(cell), loose: normalizeLooseText(cell) }))
  );
  const map: ColumnMap = {};
  const used = new Set<number>();

  for (const field of CLAIM_ORDER) {
    for (const row of keyed) {
      const hit = row.find((c) => !used.has(c.index) && c.key && fieldMatches(field, c.key, c.loose));
      if (hit) {
        map[field] = hit.index;
        used.add(hit.index);
        break;
      }
    }
  }

  if (map.title === undefined) {
    for (const row of keyed) {
      const hit = row.find((c) => !used.has(c.index) && c.key === MARKER_KEY);
      if (hit) {
        map.title = hit.index;
        used.add(hit.index);
        break;
      }
    }
  }
  return map;
}

export interface PreviewRow {
  /** Nomor baris pada sheet Excel (1-based). */
  rowNumber: number;
  values: Record<string, string>;
}

export interface ParsedImport {
  sheetName: string;
  /** Nomor baris header penanda pada sheet (1-based). */
  headerRowNumber: number;
  columnMap: ColumnMap;
  /** Teks header Excel aktual per field (dari baris header efektif/marker). */
  headerTextByField: Record<string, string>;
  previewRows: PreviewRow[];
  dataRowCount: number;
  /** Semua baris sheet (0-based) untuk lookup nilai baris gagal. */
  rawRows: RawCell[][];
  /** Indeks baris header efektif (0-based). */
  effectiveHeaderIndex: number;
}

function headerTextAt(rows: RawCell[][], markerIndex: number, effectiveIndex: number, col: number): string {
  const effective = cellText((rows[effectiveIndex] ?? [])[col] ?? null);
  if (effective) return effective;
  return cellText((rows[markerIndex] ?? [])[col] ?? null);
}

/** Baca workbook dari byte file lalu deteksi sheet/header/mapping untuk preview. */
export function parseImportWorkbook(bytes: Uint8Array): ParsedImport {
  const workbook = XLSX.read(bytes, { type: "array", cellDates: true });
  let best: ParsedImport | null = null;
  let bestScore = -1;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true }) as RawCell[][];
    const markerIndex = findHeaderRow(aoa);
    if (markerIndex < 0) continue;

    const markerMap = buildColumnMap([aoa[markerIndex] ?? []]);
    const nextRows = aoa[markerIndex + 1] ? [aoa[markerIndex + 1]] : [];
    const nextMap = nextRows.length ? buildColumnMap(nextRows) : {};
    const nextWins = Object.keys(nextMap).length > Object.keys(markerMap).length;
    const effectiveIndex = nextWins ? markerIndex + 1 : markerIndex;
    const columnMap = nextWins
      ? buildColumnMap([aoa[effectiveIndex] ?? [], aoa[markerIndex] ?? []])
      : buildColumnMap([aoa[markerIndex] ?? [], ...(nextRows.length ? nextRows : [])]);

    const score = Object.keys(columnMap).length;
    if (score <= bestScore) continue;
    bestScore = score;

    const headerTextByField: Record<string, string> = {};
    for (const def of IMPORT_FIELD_DEFS) {
      const col = columnMap[def.field];
      headerTextByField[def.field] = col === undefined ? "" : headerTextAt(aoa, markerIndex, effectiveIndex, col);
    }

    const previewRows: PreviewRow[] = [];
    let dataRowCount = 0;
    for (let i = effectiveIndex + 1; i < aoa.length; i++) {
      const row = aoa[i] ?? [];
      const values: Record<string, string> = {};
      for (const def of IMPORT_FIELD_DEFS) {
        const col = columnMap[def.field];
        values[def.field] = col === undefined ? "" : cellText(row[col]);
      }
      // Baris tanpa No. Laporan dan tanpa Judul dilewati backend (kosong/catatan/footer).
      if (!values.report_number && !values.title) continue;
      dataRowCount++;
      if (previewRows.length < 10) {
        previewRows.push({ rowNumber: i + 1, values });
      }
    }

    best = {
      sheetName,
      headerRowNumber: markerIndex + 1,
      columnMap,
      headerTextByField,
      previewRows,
      dataRowCount,
      rawRows: aoa,
      effectiveHeaderIndex: effectiveIndex,
    };
  }

  if (!best) {
    throw new Error(
      'Baris header tidak ditemukan. File harus memuat kolom "No. dan Judul Temuan Audit" pada baris header (tidak harus baris 1).'
    );
  }
  return best;
}

/** Nilai satu baris sheet (1-based) berdasarkan pemetaan kolom yang aktif. */
export function rowValuesAt(parsed: ParsedImport, sheetRowNumber: number): Record<string, string> {
  const row = parsed.rawRows[sheetRowNumber - 1] ?? [];
  const values: Record<string, string> = {};
  for (const def of IMPORT_FIELD_DEFS) {
    const col = parsed.columnMap[def.field];
    values[def.field] = col === undefined ? "" : cellText(row[col]);
  }
  return values;
}

export const TEMPLATE_HEADERS = [
  "No. Laporan",
  "Urutan",
  "Nama PT",
  "No. dan Judul Temuan Audit",
  "Penyebab",
  "Dampak",
  "Resiko",
  "Nilai",
  "Rekomendasi",
  "Due Date",
  "IA Follow Up",
  "Departemen",
  "PIC",
  "Respond Update",
  "Tanggal Done",
  "Tanggal",
];

const TEMPLATE_EXAMPLE: RawCell[] = [
  "LAP-2026-001",
  1,
  "CBU",
  "Contoh judul temuan (hapus baris ini sebelum import nyata)",
  "Contoh penyebab",
  "Contoh dampak",
  "H",
  1500000,
  "Contoh rekomendasi / action plan",
  "2026-12-31",
  "Progress",
  "Operasional",
  "Nama PIC",
  "Contoh respond update",
  "",
  "2026-08-31",
];

function writeWorkbook(workbook: XLSX.WorkBook, fileName: string) {
  const out = XLSX.write(workbook, { bookType: "xlsx", type: "array" }) as Uint8Array;
  const copy = new Uint8Array(out);
  saveBlob(new Blob([copy.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName);
}

/** Unduh template Excel: header penanda di baris 4 + 1 baris contoh + sheet petunjuk. */
export function downloadImportTemplate() {
  const aoa: RawCell[][] = [
    ["Template Import Temuan Audit — IA-DS"],
    ["Baris header terdeteksi otomatis dari kolom \"No. dan Judul Temuan Audit\" (boleh bukan baris 1). Isi data mulai baris setelah header."],
    ["Resiko: H/M/L. Tanggal: YYYY-MM-DD atau DD/MM/YYYY. Nilai: angka, boleh format Rp 1.500.000. Kolom wajib: No. Laporan, Judul, Resiko, Due Date."],
    TEMPLATE_HEADERS,
    TEMPLATE_EXAMPLE,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = TEMPLATE_HEADERS.map((h) => ({ wch: Math.max(14, h.length + 4) }));

  const guide = XLSX.utils.aoa_to_sheet([
    ["Petunjuk Import Temuan Massal IA-DS"],
    [],
    ["Kolom Excel", "Kolom Database", "Wajib?", "Keterangan"],
    ...IMPORT_FIELD_DEFS.map((d) => [d.excelLabel, d.dbColumn, d.required ? "Ya" : "Tidak", ""]),
    [],
    ["Kunci dedup (cegah duplikat): No. Laporan + Urutan + Judul (trim + lowercase)."],
    ["Sudah ada -> hanya follow-up yang diperbarui. Belum ada -> temuan baru + 1 action plan."],
    ["Satu file = satu transaksi: bila ada baris tidak valid, seluruh file ditolak dan daftar kesalahannya tampil di halaman import."],
    ["Maksimum ukuran file 10 MB. Format: .xlsx / .csv."],
    ["PIC diisi nama pengguna PIC aktif; nama yang tidak ditemukan tetap disimpan, action plan ditugaskan sementara ke pengimpor (ada peringatan di hasil)."],
  ]);
  guide["!cols"] = [{ wch: 24 }, { wch: 34 }, { wch: 10 }, { wch: 60 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Database 31082026");
  XLSX.utils.book_append_sheet(wb, guide, "Petunjuk");
  writeWorkbook(wb, "template-import-temuan.xlsx");
}

export interface ImportErrorRow {
  row: number;
  field: string;
  reason: string;
}

/** Unduh daftar baris gagal (dari respons backend) sebagai Excel, nilai asli file disertakan bila tersedia. */
export function downloadFailedRows(errors: ImportErrorRow[], parsed: ParsedImport | null) {
  const header = [
    "Baris",
    "Field",
    "Alasan",
    ...IMPORT_FIELD_DEFS.map((d) => d.excelLabel),
  ];
  const rows: RawCell[][] = [header];
  for (const err of errors) {
    const original = parsed ? rowValuesAt(parsed, err.row) : null;
    rows.push([
      err.row,
      err.field,
      err.reason,
      ...IMPORT_FIELD_DEFS.map((d) => (original ? original[d.field] ?? "" : "")),
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 8 }, { wch: 22 }, { wch: 60 }, ...IMPORT_FIELD_DEFS.map(() => ({ wch: 20 }))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Baris Gagal");
  writeWorkbook(wb, "hasil-import-gagal.xlsx");
}
