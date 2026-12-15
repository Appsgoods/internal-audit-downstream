import test from "node:test";
import assert from "node:assert/strict";
import {
  buildColumnMap,
  dedupKey,
  findHeaderRow,
  isDoneFollowUp,
  mapRiskLevel,
  parseAmount,
  parseImportDate,
  priorityFromRisk,
} from "./findings-import.ts";

test("header row is auto-detected at row 4, not assumed row 1", () => {
  const rows = [
    ["Database Temuan Internal Audit", null, null],
    ["Periode", "2026", null],
    [null, null, null],
    ["No. Laporan", "Urutan", "Nama PT", "No. dan Judul Temuan Audit", "Penyebab", "Tanggal"],
    ["LAP-001", 1, "CBU", "Judul satu", "Penyebab satu", "2026-08-31"],
  ];
  assert.equal(findHeaderRow(rows), 3);
});

test("column map covers the full spec mapping", () => {
  const header = [
    "No. Laporan", "Urutan", "Nama PT", "Judul", "Penyebab", "Dampak", "Resiko",
    "Nilai", "Rekomendasi", "Due Date", "IA Follow Up", "Departemen", "PIC",
    "Respond Update", "Tanggal Done", "Tanggal",
  ];
  const map = buildColumnMap([header]);
  assert.deepEqual(map, {
    report_number: 0,
    order: 1,
    entity: 2,
    title: 3,
    cause: 4,
    impact: 5,
    risk_level: 6,
    amount: 7,
    recommendation: 8,
    due_date: 9,
    follow_up_status: 10,
    department: 11,
    pic: 12,
    management_response: 13,
    done_date: 14,
    audit_date: 15,
  });
});

test("marker column is the title fallback when no other judul column exists", () => {
  const map = buildColumnMap([["No. Laporan", "No. dan Judul Temuan Audit", "Due Date", "Resiko"]]);
  assert.equal(map.title, 1);
  assert.equal(map.report_number, 0);
});

test("risk letters map to High/Medium/Low and priority", () => {
  assert.equal(mapRiskLevel("H"), "High");
  assert.equal(mapRiskLevel("m"), "Medium");
  assert.equal(mapRiskLevel("L"), "Low");
  assert.equal(mapRiskLevel("High"), "High");
  assert.equal(mapRiskLevel("Sedang"), "Medium");
  assert.equal(mapRiskLevel("x"), null);
  assert.equal(mapRiskLevel(""), null);
  assert.equal(priorityFromRisk("High"), "Tinggi");
  assert.equal(priorityFromRisk("Medium"), "Sedang");
  assert.equal(priorityFromRisk("Low"), "Rendah");
});

test("amounts parse Indonesian and plain formats", () => {
  assert.deepEqual(parseAmount("Rp 1.500.000"), { value: 1500000, invalid: false });
  assert.deepEqual(parseAmount("1,500,000.50"), { value: 1500000.5, invalid: false });
  assert.deepEqual(parseAmount(2500), { value: 2500, invalid: false });
  assert.deepEqual(parseAmount(""), { value: 0, invalid: false });
  assert.equal(parseAmount("-100").invalid, true);
  assert.equal(parseAmount("bukan angka").invalid, true);
});

test("dates parse ISO, DD/MM/YYYY, Indonesian month names, and empty", () => {
  assert.deepEqual(parseImportDate("2026-09-15"), { value: "2026-09-15", invalid: false });
  assert.deepEqual(parseImportDate("31/08/2026"), { value: "2026-08-31", invalid: false });
  assert.deepEqual(parseImportDate("31 Agu 2026"), { value: "2026-08-31", invalid: false });
  assert.deepEqual(parseImportDate(new Date(Date.UTC(2026, 7, 31))), { value: "2026-08-31", invalid: false });
  assert.deepEqual(parseImportDate(""), { value: null, invalid: false });
  assert.equal(parseImportDate("31/13/2026").invalid, true);
  assert.equal(parseImportDate("kemarin").invalid, true);
});

test("dedup key trims and lowercases report, order, and title", () => {
  assert.equal(
    dedupKey(" LAP-001 ", " 1 ", "Judul Satu"),
    dedupKey("lap-001", 1, "judul satu")
  );
  assert.notEqual(dedupKey("LAP-001", 1, "Judul Satu"), dedupKey("LAP-001", 2, "Judul Satu"));
});

test("done follow-up detection", () => {
  assert.equal(isDoneFollowUp("Done"), true);
  assert.equal(isDoneFollowUp("Selesai"), true);
  assert.equal(isDoneFollowUp("Progress"), false);
  assert.equal(isDoneFollowUp(""), false);
});
