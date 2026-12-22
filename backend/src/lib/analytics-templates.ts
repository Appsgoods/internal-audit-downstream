import * as XLSX from "xlsx";
import type { AnalyticsCell } from "./analytics";

// Template Excel untuk Analitik Red Flag. Satu sumber kebenaran di server:
// sheet pertama berisi header + contoh baris yang benar-benar memicu red flag
// saat dianalisis oleh analyzeRows(); sheet kedua berisi petunjuk pengisian.

export const ANALYTICS_TEMPLATE_TYPES = [
  "lembur",
  "ar_overdue",
  "selisih_persediaan",
  "sales_anomali",
] as const;

export type AnalyticsTemplateType = (typeof ANALYTICS_TEMPLATE_TYPES)[number];

export const ANALYTICS_TEMPLATE_LABELS: Record<AnalyticsTemplateType, string> = {
  lembur: "Lembur Karyawan",
  ar_overdue: "Piutang (AR) Jatuh Tempo",
  selisih_persediaan: "Selisih Persediaan",
  sales_anomali: "Penjualan Tidak Wajar",
};

export function isAnalyticsTemplateType(value: unknown): value is AnalyticsTemplateType {
  return typeof value === "string" && (ANALYTICS_TEMPLATE_TYPES as readonly string[]).includes(value);
}

export function analyticsTemplateFilename(type: AnalyticsTemplateType): string {
  return `template-analitik-${type}.xlsx`;
}

function isoDatePlus(now: Date, days: number): string {
  const d = new Date(now.getTime() + days * 86400000);
  return d.toISOString().slice(0, 10);
}

export function buildAnalyticsTemplateRows(type: AnalyticsTemplateType, now: Date = new Date()): AnalyticsCell[][] {
  if (type === "lembur") {
    return [
      ["Nama Karyawan", "Departemen", "Periode", "Jam Lembur", "Upah Lembur", "Keterangan"],
      ["Budi Santoso (Contoh)", "Produksi", "2026-01", 55, 8250000, "Contoh baris yang melebihi ambang 40 jam"],
      ["Ani Lestari (Contoh)", "Produksi", "2026-01", 20, 3000000, "Contoh baris normal"],
      ["Cici Rahmawati (Contoh)", "Gudang", "2026-01", 48, 7200000, "Contoh baris yang melebihi ambang 40 jam"],
      ["Dedi Kurniawan (Contoh)", "Logistik", "2026-01", 35, 5250000, "Contoh baris normal"],
      ["Eka Putri (Contoh)", "Keuangan", "2026-01", 42, 6300000, "Contoh baris yang melebihi ambang 40 jam"],
    ];
  }
  if (type === "ar_overdue") {
    return [
      ["Nama Pelanggan", "Nomor Faktur", "Tanggal Faktur", "Jatuh Tempo", "Sisa Piutang", "Umur (hari)"],
      ["PT Pelanggan Satu (Contoh)", "INV-2026-001", isoDatePlus(now, -75), isoDatePlus(now, -45), 125000000, 45],
      ["PT Pelanggan Dua (Contoh)", "INV-2026-002", isoDatePlus(now, -50), isoDatePlus(now, -20), 85000000, 20],
      ["PT Pelanggan Tiga (Contoh)", "INV-2026-003", isoDatePlus(now, -10), isoDatePlus(now, 20), 40000000, 0],
      ["PT Pelanggan Empat (Contoh)", "INV-2026-004", isoDatePlus(now, -90), isoDatePlus(now, -60), 210000000, 60],
      ["PT Pelanggan Lima (Contoh)", "INV-2026-005", isoDatePlus(now, -30), isoDatePlus(now, -5), 55000000, 5],
    ];
  }
  if (type === "selisih_persediaan") {
    return [
      ["Kode Item", "Nama Barang", "Stok Sistem", "Stok Fisik", "Selisih", "Satuan"],
      ["BRG-001 (Contoh)", "Bahan Baku A", 100, 95, -5, "kg"],
      ["BRG-002 (Contoh)", "Bahan Baku B", 250, 250, 0, "kg"],
      ["BRG-003 (Contoh)", "Kemasan C", 80, 86, 6, "pcs"],
      ["BRG-004 (Contoh)", "Suku Cadang D", 40, 40, 0, "pcs"],
      ["BRG-005 (Contoh)", "Produk Jadi E", 150, 142, -8, "pcs"],
    ];
  }
  // sales_anomali: butuh minimal 5 nilai penjualan agar z-score dihitung.
  return [
    ["Tanggal", "Produk", "Wilayah", "Penjualan", "Nilai"],
    [isoDatePlus(now, -9), "Produk A (Contoh)", "Jakarta", 100, 100000000],
    [isoDatePlus(now, -8), "Produk A (Contoh)", "Bandung", 105, 105000000],
    [isoDatePlus(now, -7), "Produk B (Contoh)", "Surabaya", 95, 95000000],
    [isoDatePlus(now, -6), "Produk B (Contoh)", "Semarang", 110, 110000000],
    [isoDatePlus(now, -5), "Produk C (Contoh)", "Medan", 98, 98000000],
    [isoDatePlus(now, -4), "Produk C (Contoh)", "Makassar", 102, 102000000],
    [isoDatePlus(now, -3), "Produk D (Contoh)", "Jakarta", 108, 108000000],
    [isoDatePlus(now, -2), "Produk D (Contoh)", "Bandung", 92, 92000000],
    [isoDatePlus(now, -1), "Produk E (Contoh)", "Surabaya", 101, 101000000],
    [isoDatePlus(now, 0), "Produk E (Contoh)", "Semarang", 850, 850000000],
  ];
}

export function buildAnalyticsTemplateGuide(type: AnalyticsTemplateType): string[][] {
  const label = ANALYTICS_TEMPLATE_LABELS[type];
  const common = [
    ["Petunjuk Pengisian Template Analitik Red Flag"],
    [],
    ["Jenis template", label],
    ["Cara pakai", "Isi baris data pada sheet pertama (mulai baris 2) dengan data asli, lalu unggah berkas di menu Analitik Red Flag."],
    ["Baris contoh", "Baris contoh pada sheet pertama dapat dihapus atau ditimpa; baris contoh sengaja dibuat memicu red flag."],
    ["Format berkas", "Simpan sebagai .xlsx atau .csv. Aplikasi hanya membaca sheet pertama; baris pertama wajib berisi header kolom."],
    ["Ambang", "Ambang dapat diubah saat unggah (opsional). Kosongkan untuk memakai ambang bawaan jenis data."],
  ];
  let detail: string[][] = [];
  if (type === "lembur") {
    detail = [
      ["Kolom wajib", "Nama Karyawan, Jam Lembur"],
      ["Kolom opsional", "Departemen, Periode, Upah Lembur, Keterangan"],
      ["Aturan deteksi", "Baris ditandai bila Jam Lembur melebihi ambang (bawaan 40 jam)."],
      ["Format angka", "Angka biasa (mis. 55) atau format Indonesia (mis. Rp 8.250.000)."],
    ];
  } else if (type === "ar_overdue") {
    detail = [
      ["Kolom wajib", "Nama Pelanggan, Jatuh Tempo, Sisa Piutang"],
      ["Kolom opsional", "Nomor Faktur, Tanggal Faktur, Umur (hari)"],
      ["Aturan deteksi", "Baris ditandai bila Jatuh Tempo sudah lewat dari hari ini dan Sisa Piutang lebih dari 0."],
      ["Format tanggal", "YYYY-MM-DD atau DD/MM/YYYY (mis. 2026-01-31)."],
    ];
  } else if (type === "selisih_persediaan") {
    detail = [
      ["Kolom wajib", "Nama Barang, Selisih — atau pasangan Stok Sistem dan Stok Fisik"],
      ["Kolom opsional", "Kode Item, Satuan"],
      ["Aturan deteksi", "Baris ditandai bila nilai mutlak selisih lebih besar atau sama dengan ambang (bawaan 1)."],
      ["Catatan", "Bila kolom Selisih kosong, aplikasi menghitung Stok Sistem dikurangi Stok Fisik."],
    ];
  } else {
    detail = [
      ["Kolom wajib", "Produk, Penjualan (atau Sales/Omzet), Nilai (atau Amount/Total)"],
      ["Kolom opsional", "Tanggal, Wilayah"],
      ["Aturan deteksi", "Baris ditandai bila Nilai penjualan merupakan outlier statistik (z-score di atas ambang, bawaan 2)."],
      ["Catatan", "Perlu minimal 5 baris bernilai numerik agar rata-rata dan simpangan baku dapat dihitung."],
    ];
  }
  return [...common, ...detail];
}

function setColumnWidths(rows: AnalyticsCell[][]): XLSX.ColInfo[] {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      const len = String(cell ?? "").length + 2;
      widths[i] = Math.max(widths[i] ?? 12, Math.min(len, 60));
    });
  }
  return widths.map((wch) => ({ wch }));
}

export function buildAnalyticsTemplate(
  type: AnalyticsTemplateType,
  now: Date = new Date()
): { filename: string; buffer: ArrayBuffer; datasetType: AnalyticsTemplateType; label: string } {
  const wb = XLSX.utils.book_new();
  const dataRows = buildAnalyticsTemplateRows(type, now);
  const dataSheet = XLSX.utils.aoa_to_sheet(dataRows);
  dataSheet["!cols"] = setColumnWidths(dataRows);
  XLSX.utils.book_append_sheet(wb, dataSheet, "Data");
  const guideRows = buildAnalyticsTemplateGuide(type);
  const guideSheet = XLSX.utils.aoa_to_sheet(guideRows);
  guideSheet["!cols"] = [{ wch: 22 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, guideSheet, "Petunjuk");
  const buffer = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return {
    filename: analyticsTemplateFilename(type),
    buffer,
    datasetType: type,
    label: ANALYTICS_TEMPLATE_LABELS[type],
  };
}
