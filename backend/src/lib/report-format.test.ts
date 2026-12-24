import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTipTapDocFromPayload,
  DEFAULT_REPORT_TEMPLATE,
  fillTemplate,
  formatTanggalId,
  riskLabel,
  sanitizeReportFinding,
  sanitizeReportPayload,
  sanitizeReportTemplate,
} from "./report-format.ts";

test("template report default memakai placeholder, bukan nama perusahaan hardcode", () => {
  assert.match(DEFAULT_REPORT_TEMPLATE.executive.opening, /\{\{area_audit\}\}/);
  assert.match(DEFAULT_REPORT_TEMPLATE.executive.opening, /\{\{periode\}\}/);
  assert.doesNotMatch(DEFAULT_REPORT_TEMPLATE.executive.opening, /IA-DS|Internal Audit Downstream/);
});

test("sanitizeReportTemplate mempertahankan field valid dan mengganti yang rusak", () => {
  const config = sanitizeReportTemplate({
    executive: { title: "RINGKASAN EKSEKUTIF", opening: "" },
    audit: { labels: { dasar: "DASAR" }, default_scope: ["Satu", "", 42] },
    signers: [{ jabatan: " Ketua Tim " }, "Anggota", { jabatan: "" }],
  });
  assert.equal(config.executive.title, "RINGKASAN EKSEKUTIF");
  assert.equal(config.executive.opening, DEFAULT_REPORT_TEMPLATE.executive.opening);
  assert.equal(config.audit.labels.dasar, "DASAR");
  assert.deepEqual(config.audit.default_scope, ["Satu"]);
  assert.deepEqual(config.signers, [{ jabatan: "Ketua Tim" }, { jabatan: "Anggota" }]);
  assert.equal(sanitizeReportTemplate(null).executive.title, "EXECUTIVE SUMMARY");
});

test("fillTemplate hanya mengisi placeholder yang dikenal", () => {
  assert.equal(fillTemplate("Area {{area_audit}} periode {{periode}} {{lain}}", { area_audit: "Persediaan", periode: "2026" }),
    "Area Persediaan periode 2026 {{lain}}");
});

test("riskLabel memetakan prioritas dan level risiko", () => {
  assert.equal(riskLabel("Tinggi", null), "Tinggi");
  assert.equal(riskLabel("Sedang", "Medium"), "Menengah");
  assert.equal(riskLabel(null, "Low"), "Rendah");
  assert.equal(riskLabel("Rendah", "High"), "Tinggi");
});

test("formatTanggalId menghasilkan format Indonesia", () => {
  assert.equal(formatTanggalId("2026-11-14"), "14 November 2026");
  assert.equal(formatTanggalId("2026-01-05T10:00:00Z"), "5 Januari 2026");
  assert.equal(formatTanggalId(null), "-");
});

test("sanitize data_table merges: header horizontal, clamp batas, anti-overlap", () => {
  const finding = sanitizeReportFinding({
    judul: "Uji merge",
    kondisi: "Kondisi",
    data_table: {
      headers: ["A", "B"],
      rows: [["1", "2"], ["3", "4"]],
      merges: [
        { r: -1, c: 0, rowspan: 1, colspan: 2 },
        { r: -1, c: 1, rowspan: 1, colspan: 1 },
        { r: 0, c: 0, rowspan: 3, colspan: 1 },
        { r: 0, c: 1, rowspan: 1, colspan: 2 },
        { r: 1, c: 1, rowspan: 1, colspan: 1 },
      ],
    },
  });
  assert.deepEqual(finding.data_table.merges, [
    { r: -1, c: 0, rowspan: 1, colspan: 2 },
    { r: 1, c: 1, rowspan: 1, colspan: 1 },
  ]);
});

test("buildTipTapDocFromPayload menanam dokumen dari header + temuan", () => {
  const payload = sanitizeReportPayload({
    header: { nomor_laporan: "IA-1", audit_title: "Audit Gudang", periode: "Jan 2026", tanggal: "2026-01-05", dari: "Auditor A", dasar: "Surat Tugas 1" },
    findings: [{
      judul: "Temuan X", indikasi: "Tinggi", kondisi: "Kondisi X", kategori: "Operasional",
      faktor: ["Penyebab X"], indikasi_risiko: ["Dampak X"], rekomendasi: ["Perbaiki X"],
      konfirmasi_isi: "Setuju",
      action_plans: [{ text: "Lakukan X", pic_id: "11111111-1111-1111-1111-111111111111", due_date: "2026-02-03" }],
    }],
  });
  const doc = buildTipTapDocFromPayload(payload, new Map([["11111111-1111-1111-1111-111111111111", "Budi"]])) as { type: string; content: unknown[] };
  const flat = JSON.stringify(doc);
  assert.equal(doc.type, "doc");
  assert.match(flat, /Audit Gudang/);
  assert.match(flat, /Surat Tugas 1/);
  assert.match(flat, /1\. Temuan Audit/);
  assert.match(flat, /2\. Faktor Penyebab/);
  assert.match(flat, /3\. Indikasi Risiko/);
  assert.match(flat, /6\. Action Plan/);
  assert.match(flat, /Kondisi X/);
  assert.match(flat, /Kategori: Operasional/);
  assert.match(flat, /Risiko: Tinggi/);
  assert.match(flat, /Budi/);
  assert.match(flat, /3 Feb 2026/);
});

test("buildTipTapDocFromPayload memberi nomor bagian berlanjut untuk temuan berikutnya", () => {
  const payload = sanitizeReportPayload({
    header: { nomor_laporan: "IA-2" },
    findings: [
      { judul: "Temuan A", kondisi: "Kondisi A" },
      { judul: "Temuan B", kondisi: "Kondisi B" },
    ],
  });
  const flat = JSON.stringify(buildTipTapDocFromPayload(payload));
  assert.match(flat, /1\. Temuan Audit/);
  assert.match(flat, /6\. Action Plan/);
  assert.match(flat, /7\. Temuan Audit/);
  assert.match(flat, /8\. Faktor Penyebab/);
  assert.match(flat, /12\. Action Plan/);
  assert.match(flat, /\[Faktor penyebab\]/);
});
