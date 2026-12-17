import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRows, parseDateCell, parseNumberCell } from "./analytics.ts";

test("parseNumberCell handles Indonesian formats", () => {
  assert.equal(parseNumberCell("Rp 1.500.000"), 1500000);
  assert.equal(parseNumberCell("12,5"), 12.5);
  assert.equal(parseNumberCell("(2.500)"), -2500);
  assert.equal(parseNumberCell(42), 42);
  assert.equal(parseNumberCell("bukan angka"), null);
});

test("parseDateCell handles excel serial and dd/mm/yyyy", () => {
  assert.equal(parseDateCell("01/12/2026")?.toISOString().slice(0, 10), "2026-12-01");
  assert.equal(parseDateCell("2026-12-01")?.toISOString().slice(0, 10), "2026-12-01");
  assert.equal(parseDateCell(46000)?.toISOString().slice(0, 10), "2025-12-09");
  assert.equal(parseDateCell(""), null);
});

test("lembur rule flags rows above threshold", () => {
  const result = analyzeRows([
    ["Nama Karyawan", "Jam Lembur", "Departemen"],
    ["Budi", 55, "Produksi"],
    ["Ani", 20, "Produksi"],
    ["Cici", "48", "Gudang"],
  ]);
  assert.equal(result.dataset_type, "lembur");
  assert.equal(result.total_rows, 3);
  assert.deepEqual(result.flagged.map((f) => f.label), ["Budi", "Cici"]);
});

test("AR overdue rule flags past-due balances only", () => {
  const result = analyzeRows([
    ["Pelanggan", "Jatuh Tempo", "Sisa Piutang"],
    ["PT A", "01/01/2026", 1000000],
    ["PT B", "31/12/2099", 500000],
    ["PT C", "01/01/2026", 0],
  ], undefined, new Date(Date.UTC(2026, 11, 21)));
  assert.equal(result.dataset_type, "ar_overdue");
  assert.deepEqual(result.flagged.map((f) => f.label), ["PT A"]);
});

test("inventory difference rule flags non-zero differences", () => {
  const result = analyzeRows([
    ["Item", "Stok Sistem", "Stok Fisik"],
    ["Barang 1", 100, 97],
    ["Barang 2", 50, 50],
  ]);
  assert.equal(result.dataset_type, "selisih_persediaan");
  assert.deepEqual(result.flagged.map((f) => f.label), ["Barang 1"]);
});

test("sales anomaly flags statistical outliers", () => {
  const rows: Array<Array<string | number>> = [["Pelanggan", "Nilai Penjualan"]];
  for (let i = 0; i < 9; i++) rows.push([`PT ${i}`, 100]);
  rows.push(["PT Jumbo", 10000]);
  const result = analyzeRows(rows);
  assert.equal(result.dataset_type, "sales_anomali");
  assert.deepEqual(result.flagged.map((f) => f.label), ["PT Jumbo"]);
});
