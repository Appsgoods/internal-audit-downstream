import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_REPORT_TEMPLATE,
  fillTemplate,
  formatTanggalId,
  riskLabel,
  sanitizeReportFinding,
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
