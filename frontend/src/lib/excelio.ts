import ExcelJS from "exceljs";

// Helper tipis ExcelJS yang dipakai browser (bukan Node): baca workbook dari
// byte dan bangun workbook dari array-of-arrays. Dipisah dari halaman agar
// logika konversi sel/merged cell bisa diuji tanpa DOM.

export type RawCell = string | number | Date | boolean | null | undefined;

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function excelValueToRaw(value: ExcelJS.CellValue): RawCell {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object") {
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join("");
    }
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return excelValueToRaw(value.result as ExcelJS.CellValue);
    if ("error" in value) return null;
  }
  return String(value);
}

/** AoA dari worksheet ExcelJS; nilai sel tergabung diambil dari master cell. */
export function worksheetToAoa(ws: ExcelJS.Worksheet): RawCell[][] {
  const rows: RawCell[][] = [];
  const rowCount = ws.rowCount;
  const colCount = ws.columnCount;
  for (let r = 1; r <= rowCount; r++) {
    const row = ws.getRow(r);
    const values: RawCell[] = [];
    for (let col = 1; col <= colCount; col++) {
      const cell = row.getCell(col);
      const master = cell.master ?? cell;
      values.push(excelValueToRaw(master.value));
    }
    rows.push(values);
  }
  return rows;
}

export async function loadWorkbook(bytes: Uint8Array): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
  return workbook;
}

/** Parser CSV kecil (kutip ganda, koma di dalam kutip, CRLF) untuk browser. */
export function parseCsvToRows(text: string): RawCell[][] {
  const input = text.replace(/^\uFEFF/, "");
  const rows: RawCell[][] = [];
  let row: RawCell[] = [];
  let field = "";
  let inQuotes = false;
  let touched = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
      touched = true;
      continue;
    }
    if (ch === '"' && field === "") { inQuotes = true; touched = true; }
    else if (ch === ",") { row.push(field); field = ""; touched = true; }
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(field); field = ""; rows.push(row); row = []; touched = false;
    } else { field += ch; touched = true; }
  }
  if (touched || field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((cell) => String(cell ?? "").trim() !== ""));
}

export function isCsvFile(fileName: string | undefined): boolean {
  return Boolean(fileName && fileName.toLowerCase().endsWith(".csv"));
}

export function decodeCsvBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Error("File .csv harus berupa teks UTF-8 yang valid.");
  }
}

export async function buildWorkbookBlob(
  sheets: Array<{ name: string; rows: RawCell[][]; widths?: number[] }>
): Promise<Blob> {
  const workbook = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const ws = workbook.addWorksheet(sheet.name);
    ws.addRows(sheet.rows);
    sheet.widths?.forEach((width, index) => {
      ws.getColumn(index + 1).width = width;
    });
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer as ArrayBuffer], { type: XLSX_MIME });
}
