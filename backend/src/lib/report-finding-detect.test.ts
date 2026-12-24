import test from "node:test";
import assert from "node:assert/strict";
import { detectFindingDrafts } from "./report-finding-detect.ts";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (value: string) => ({ type: "paragraph", content: [text(value)] });
const heading = (value: string, level = 2) => ({ type: "heading", attrs: { level }, content: [text(value)] });

test("detectFindingDrafts mengambil heading temuan + field followup, bukan executive summary", () => {
  const json = {
    type: "doc",
    content: [
      heading("EXECUTIVE SUMMARY", 1),
      paragraph("Ringkasan hasil audit."),
      heading("Temuan A"),
      paragraph("Faktor Penyebab: sebab A"),
      paragraph("Indikasi Risiko: Tinggi"),
      paragraph("Rekomendasi Internal Audit: lakukan A"),
      paragraph("Tanggapan Manajemen: setuju A"),
      paragraph("Action Plan Management: plan A"),
      heading("Temuan B"),
      paragraph("Faktor Penyebab: sebab B"),
      paragraph("Indikasi Risiko: Rendah"),
    ],
  };
  const drafts = detectFindingDrafts(json);
  assert.equal(drafts.length, 2, "executive summary tidak menjadi temuan");
  assert.equal(drafts[0].title, "Temuan A");
  assert.equal(drafts[0].risk_level, "Tinggi");
  assert.match(String(drafts[0].cause), /sebab A/);
  assert.match(String(drafts[0].recommendation), /lakukan A/);
  assert.match(String(drafts[0].management_response), /setuju A/);
  assert.match(String(drafts[0].action_plan), /plan A/);
  assert.equal(drafts[1].risk_level, "Rendah");
});

test("detectFindingDrafts mengabaikan heading tanpa label temuan dan konten kosong", () => {
  assert.deepEqual(detectFindingDrafts(null), []);
  assert.deepEqual(detectFindingDrafts({ type: "doc", content: [heading("Pendahuluan"), paragraph("biasa saja")] }), []);
});

test("detectFindingDrafts membaca struktur template terbaru (heading per bagian + tabel action plan)", () => {
  const cell = (v: string) => ({ type: "tableCell", content: [paragraph(v)] });
  const json = {
    type: "doc",
    content: [
      heading("LAPORAN HASIL AUDIT", 1),
      heading("1. Temuan Audit"),
      paragraph("Pemisahan area bahan baku tidak jelas"),
      paragraph("Kategori: Operasional — Gudang"),
      heading("2. Faktor Penyebab"),
      paragraph("Belum ada penanda batas area"),
      heading("3. Indikasi Risiko"),
      paragraph("Material tercampur dan sulit dilacak"),
      paragraph("Risiko: Tinggi"),
      heading("4. Rekomendasi"),
      paragraph("Pasang line marking"),
      heading("5. Tanggapan Manajemen"),
      paragraph("Manajemen menyetujui"),
      heading("6. Action Plan"),
      {
        type: "table",
        content: [
          { type: "tableRow", content: [cell("No"), cell("Tindakan"), cell("PIC"), cell("Target Selesai"), cell("Status")] },
          { type: "tableRow", content: [cell("1"), cell("Pasang line marking"), cell("Budi Santoso"), cell("13 Jun 2026"), cell("Berjalan")] },
        ],
      },
    ],
  };
  const drafts = detectFindingDrafts(json);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].title, "Pemisahan area bahan baku tidak jelas");
  assert.equal(drafts[0].kategori, "Operasional — Gudang");
  assert.equal(drafts[0].cause, "Belum ada penanda batas area");
  assert.equal(drafts[0].impact, "Material tercampur dan sulit dilacak");
  assert.equal(drafts[0].risk_level, "Tinggi");
  assert.equal(drafts[0].recommendation, "Pasang line marking");
  assert.equal(drafts[0].management_response, "Manajemen menyetujui");
  assert.equal(drafts[0].action_plan, "Pasang line marking");
  assert.equal(drafts[0].pic_name, "Budi Santoso");
  assert.equal(drafts[0].target_date, "2026-06-13");
});

test("detectFindingDrafts mengabaikan placeholder template kosong", () => {
  const json = {
    type: "doc",
    content: [
      heading("1. Temuan Audit"),
      paragraph("[Uraian temuan audit]"),
      heading("2. Faktor Penyebab"),
      paragraph("[Faktor penyebab]"),
    ],
  };
  const drafts = detectFindingDrafts(json);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].title, "");
  assert.equal(drafts[0].cause, "");
});

test("detectFindingDrafts memberi risiko kosong bila Indikasi Risiko tidak lengkap", () => {
  const drafts = detectFindingDrafts({
    type: "doc",
    content: [heading("Temuan tanpa risiko"), paragraph("Indikasi Risiko:"), paragraph("Faktor Penyebab: x")],
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].risk_level, "");
});

test("detectFindingDrafts mengabaikan tabel info & narasi laporan, hanya membaca blok temuan", () => {
  const cell = (v: string, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [paragraph(v)] });
  const table = (rows: string[][], header = false) => ({
    type: "table",
    content: rows.map((cells) => ({ type: "tableRow", content: cells.map((v) => cell(v, header)) })),
  });
  const headerNodes = [
    heading("LAPORAN HASIL AUDIT", 1),
    paragraph("INTERNAL USE ONLY"),
    table([
      ["Judul Audit", "GENERAL AUDIT PT. CBU"],
      ["No. Dokumen", "ST-001/IA/DS"],
      ["Periode Audit", "23 Desember 2026 s.d. 31 Desember 2026"],
      ["Auditor", "Ambron"],
    ]),
    heading("Dasar Pemeriksaan"),
    paragraph("Surat Tugas No. ST-001/IA/DS tanggal 23 Desember 2026"),
    heading("Overview"),
    paragraph("Pemeriksaan dilakukan atas 1 temuan."),
  ];
  assert.deepEqual(detectFindingDrafts({ type: "doc", content: headerNodes }), []);

  const templateNodes = [
    heading("1. Temuan Audit"),
    paragraph("[Uraian temuan audit]"),
    heading("2. Faktor Penyebab"),
    paragraph("[Faktor penyebab]"),
    heading("3. Indikasi Risiko"),
    paragraph("[Indikasi risiko]"),
    heading("4. Rekomendasi"),
    paragraph("[Rekomendasi]"),
    heading("5. Tanggapan Manajemen"),
    paragraph("[Tanggapan manajemen]"),
    heading("6. Action Plan"),
    table([
      ["No", "Tindakan", "PIC", "Target Selesai", "Status"],
      ["1", "Pasang line marking", "Budi", "13 Jun 2026", "[Status]"],
    ], true),
    table([
      ["Disusun oleh", "Diketahui oleh"],
      ["[Nama Auditor]", "[Nama Penyetuju]"],
    ]),
  ];
  const drafts = detectFindingDrafts({ type: "doc", content: [...headerNodes, ...templateNodes] });
  assert.equal(drafts.length, 1, "tabel info & narasi tidak menjadi temuan palsu");
  assert.equal(drafts[0].title, "");
  assert.equal(drafts[0].action_plan, "Pasang line marking");
  assert.equal(drafts[0].pic_name, "Budi");
  assert.equal(drafts[0].target_date, "2026-06-13");
});
