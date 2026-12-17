// Mesin red-flag sederhana dari spreadsheet (Excel/CSV): baris yang
// janggal ditandai dengan alasannya, bukan difonis. Jenis dataset
// dideteksi dari nama kolom — lembur, piutang/AR jatuh tempo, selisih
// persediaan, dan penjualan tidak wajar (outlier statistik). Semua angka
// memakai parser format Indonesia (Rp, titik ribuan, koma desimal).

export type AnalyticsCell = string | number | boolean | null;

export type AnalyticsFlag = {
  row: number;
  label: string;
  reasons: string[];
  data: Record<string, string>;
};

export type AnalyticsResult = {
  dataset_type: string;
  total_rows: number;
  threshold: number;
  flagged: AnalyticsFlag[];
};

function normalizeHeader(value: AnalyticsCell): string {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function parseNumberCell(value: AnalyticsCell): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  let text = value.replace(/rp/gi, "").replace(/\s+/g, "").trim();
  if (!text) return null;
  const negative = text.startsWith("(") && text.endsWith(")");
  if (negative) text = text.slice(1, -1);
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d+,\d+$/.test(text) && !text.includes(".")) {
    text = text.replace(",", ".");
  }
  const digitsOnly = text.replace(/[^\d.\-]/g, "");
  if (!digitsOnly || digitsOnly === "-" || digitsOnly === "." || digitsOnly === "-.") return null;
  const n = Number(digitsOnly);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export function parseDateCell(value: AnalyticsCell): Date | null {
  if (typeof value === "number" && value > 20000 && value < 80000) {
    // Serial tanggal Excel (epoch 1899-12-30).
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86400000);
  }
  if (typeof value !== "string" || !value.trim()) return null;
  const text = value.trim();
  const slash = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(text);
  if (slash) {
    const day = Number(slash[1]);
    const month = Number(slash[2]);
    const year = Number(slash[3]) < 100 ? 2000 + Number(slash[3]) : Number(slash[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = Date.parse(text);
  return Number.isNaN(parsed) ? null : new Date(parsed);
}

function findColumn(headers: string[], ...needles: string[]): number {
  for (let i = 0; i < headers.length; i++) {
    if (needles.some((needle) => headers[i].includes(needle))) return i;
  }
  return -1;
}

function rowLabel(headers: string[], row: AnalyticsCell[], rowNumber: number): string {
  const candidates = ["nama", "karyawan", "item", "barang", "pelanggan", "customer", "produk", "deskripsi"];
  for (let i = 0; i < headers.length; i++) {
    if (candidates.some((c) => headers[i].includes(c))) {
      const value = String(row[i] ?? "").trim();
      if (value) return value.slice(0, 120);
    }
  }
  const first = String(row[0] ?? "").trim();
  return first ? first.slice(0, 120) : `Baris ${rowNumber}`;
}

function rowData(headers: string[], row: AnalyticsCell[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < Math.min(headers.length, 12); i++) {
    out[headers[i] || `kolom${i + 1}`] = String(row[i] ?? "").slice(0, 120);
  }
  return out;
}

export function analyzeRows(
  rows: AnalyticsCell[][],
  thresholdInput?: number,
  now: Date = new Date()
): AnalyticsResult {
  const nonEmpty = rows.filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (!nonEmpty.length) {
    return { dataset_type: "tidak_dikenali", total_rows: 0, threshold: thresholdInput ?? 0, flagged: [] };
  }
  const headers = nonEmpty[0].map(normalizeHeader);
  const dataRows = nonEmpty.slice(1);
  const flags: AnalyticsFlag[] = [];
  let datasetType = "tidak_dikenali";
  let threshold = thresholdInput ?? 0;

  const lemburCol = findColumn(headers, "lembur", "overtime");
  const dueCol = findColumn(headers, "jatuh", "duedate", "due");
  const arAmountCol = findColumn(headers, "sisa", "piutang", "tagihan", "outstanding", "aramount");
  const selisihCol = findColumn(headers, "selisih");
  const sistemCol = findColumn(headers, "sistem", "book", "tercatat");
  const fisikCol = findColumn(headers, "fisik", "opname", "actual");
  const salesCol = findColumn(headers, "penjualan", "sales", "omzet", "revenue");
  const valueCol = findColumn(headers, "nilai", "amount", "total", "qty", "jumlah", "volume");

  const pushFlag = (rowIdx: number, reasons: string[]) => {
    const row = dataRows[rowIdx];
    flags.push({
      row: rowIdx + 2,
      label: rowLabel(headers, row, rowIdx + 2),
      reasons,
      data: rowData(headers, row),
    });
  };

  if (lemburCol >= 0) {
    datasetType = "lembur";
    if (!threshold) threshold = 40;
    dataRows.forEach((row, idx) => {
      const hours = parseNumberCell(row[lemburCol]);
      if (hours !== null && hours > threshold) {
        pushFlag(idx, [`Jam lembur ${hours} melebihi ambang ${threshold} jam`]);
      }
    });
  } else if (dueCol >= 0 && arAmountCol >= 0) {
    datasetType = "ar_overdue";
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    dataRows.forEach((row, idx) => {
      const due = parseDateCell(row[dueCol]);
      const amount = parseNumberCell(row[arAmountCol]);
      if (due && amount !== null && amount > 0 && due.getTime() < startOfToday.getTime()) {
        const days = Math.floor((startOfToday.getTime() - due.getTime()) / 86400000);
        pushFlag(idx, [`Jatuh tempo ${due.toISOString().slice(0, 10)} (${days} hari lewat) dengan sisa piutang ${amount}`]);
      }
    });
  } else if (selisihCol >= 0 || (sistemCol >= 0 && fisikCol >= 0)) {
    datasetType = "selisih_persediaan";
    if (!threshold) threshold = 1;
    dataRows.forEach((row, idx) => {
      let diff: number | null = null;
      if (selisihCol >= 0) {
        diff = parseNumberCell(row[selisihCol]);
      } else {
        const system = parseNumberCell(row[sistemCol]);
        const physical = parseNumberCell(row[fisikCol]);
        if (system !== null && physical !== null) diff = system - physical;
      }
      if (diff !== null && Math.abs(diff) >= threshold) {
        pushFlag(idx, [`Selisih persediaan ${diff} (ambang ${threshold})`]);
      }
    });
  } else if (salesCol >= 0 && valueCol >= 0) {
    datasetType = "sales_anomali";
    if (!threshold) threshold = 2;
    const values = dataRows.map((row) => parseNumberCell(row[valueCol]));
    const valid = values.filter((v): v is number => v !== null);
    if (valid.length >= 5) {
      const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
      const variance = valid.reduce((a, b) => a + (b - mean) ** 2, 0) / valid.length;
      const std = Math.sqrt(variance);
      if (std > 0) {
        dataRows.forEach((row, idx) => {
          const value = values[idx];
          if (value === null) return;
          const z = (value - mean) / std;
          if (z > threshold) {
            pushFlag(idx, [`Nilai penjualan ${value} adalah outlier statistik (z-score ${z.toFixed(1)}, rata-rata ${Math.round(mean)})`]);
          }
        });
      }
    }
  } else {
    // Fallback generik: outlier pada kolom numerik pertama yang cukup data.
    const numericCol = headers.findIndex((_, colIdx) => {
      const hits = dataRows.filter((row) => parseNumberCell(row[colIdx]) !== null).length;
      return hits >= Math.max(5, Math.floor(dataRows.length * 0.7));
    });
    if (numericCol >= 0) {
      datasetType = "outlier_umum";
      if (!threshold) threshold = 2.5;
      const values = dataRows.map((row) => parseNumberCell(row[numericCol]));
      const valid = values.filter((v): v is number => v !== null);
      if (valid.length >= 5) {
        const mean = valid.reduce((a, b) => a + b, 0) / valid.length;
        const std = Math.sqrt(valid.reduce((a, b) => a + (b - mean) ** 2, 0) / valid.length);
        if (std > 0) {
          dataRows.forEach((row, idx) => {
            const value = values[idx];
            if (value === null) return;
            const z = Math.abs((value - mean) / std);
            if (z > threshold) {
              pushFlag(idx, [`Nilai ${headers[numericCol]} sebesar ${value} adalah outlier (z-score ${z.toFixed(1)})`]);
            }
          });
        }
      }
    }
  }

  return { dataset_type: datasetType, total_rows: dataRows.length, threshold, flagged: flags };
}
