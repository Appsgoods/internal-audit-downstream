import test from "node:test";
import assert from "node:assert/strict";
import { applyDraftToDocJson, removeBlockFromDocJson, type FindingDraftLike } from "./findingDocSync.ts";

const text = (value: string) => ({ type: "text", text: value });
const para = (value: string) => ({ type: "paragraph", content: value ? [text(value)] : [] });
const heading = (value: string) => ({ type: "heading", attrs: { level: 2 }, content: [text(value)] });
const cell = (value: string) => ({ type: "tableCell", content: [para(value)] });
const row = (cells: string[]) => ({ type: "tableRow", content: cells.map(cell) });

const signatureTable = {
  type: "table",
  content: [
    row(["Disusun oleh", "Diketahui oleh"]),
    row(["[Nama Auditor]", "[Nama Penyetuju]"]),
  ],
};

const numberedTemplateDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [text("LAPORAN HASIL AUDIT")] },
    para("INTERNAL USE ONLY"),
    heading("1. Temuan Audit"),
    para("[Uraian temuan audit]"),
    heading("2. Faktor Penyebab"),
    para("[Faktor penyebab]"),
    heading("3. Indikasi Risiko"),
    para("[Indikasi risiko]"),
    heading("4. Rekomendasi"),
    para("[Rekomendasi]"),
    heading("5. Tanggapan Manajemen"),
    para("[Tanggapan manajemen]"),
    heading("6. Action Plan"),
    {
      type: "table",
      content: [
        row(["No", "Tindakan", "PIC", "Target Selesai", "Status"]),
        row(["1", "[Tindakan]", "[PIC]", "[Target selesai]", "[Status]"]),
      ],
    },
    signatureTable,
  ],
};

const draft: FindingDraftLike = {
  title: "Pemisahan area bahan baku tidak jelas",
  kategori: "Operasional — Gudang",
  cause: "Belum ada penanda batas area",
  impact: "Material tercampur",
  risk_level: "Tinggi",
  recommendation: "Pasang line marking",
  management_response: "Manajemen menyetujui",
  action_plan: "Pasang line marking zona",
  pic_name: "Budi Santoso",
  target_date: "2026-06-13",
};

function headingTexts(doc: any): string[] {
  return (doc.content as any[]).filter((n) => n.type === "heading").map((n) => n.content?.[0]?.text ?? "");
}

function lastNode(doc: any): any {
  const content = doc.content as any[];
  return content[content.length - 1];
}

test("applyDraftToDocJson mengisi blok template bernomor yang sudah ada tanpa merusak tanda tangan", () => {
  const after = applyDraftToDocJson(numberedTemplateDoc, draft, 0);
  const body = JSON.stringify(after);
  assert.match(body, /Pemisahan area bahan baku tidak jelas/);
  assert.match(body, /Kategori: Operasional — Gudang/);
  assert.match(body, /Risiko: Tinggi/);
  assert.match(body, /13 Jun 2026/);
  assert.match(body, /Pasang line marking zona/);
  assert.match(body, /Disusun oleh/);
  assert.equal(JSON.stringify(lastNode(after)), JSON.stringify(signatureTable));
  assert.deepEqual(headingTexts(after).slice(1), [
    "1. Temuan Audit", "2. Faktor Penyebab", "3. Indikasi Risiko",
    "4. Rekomendasi", "5. Tanggapan Manajemen", "6. Action Plan",
  ]);
});

test("applyDraftToDocJson menambah temuan manual sebagai blok template baru sebelum tanda tangan", () => {
  const draft2: FindingDraftLike = {
    title: "Temuan kedua dari panel", kategori: "", cause: "Penyebab kedua", impact: "",
    risk_level: "Menengah", recommendation: "", management_response: "", action_plan: "Briefing petugas",
    pic_name: "Sari", target_date: "2026-07-01",
  };
  const after = applyDraftToDocJson(numberedTemplateDoc, draft2, 1);
  const headings = headingTexts(after);
  assert.deepEqual(headings.slice(-6), [
    "7. Temuan Audit", "8. Faktor Penyebab", "9. Indikasi Risiko",
    "10. Rekomendasi", "11. Tanggapan Manajemen", "12. Action Plan",
  ]);
  const body = JSON.stringify(after);
  assert.match(body, /Temuan kedua dari panel/);
  assert.match(body, /\[Faktor penyebab\]|Penyebab kedua/);
  assert.match(body, /\[Indikasi risiko\]/);
  assert.match(body, /\[Tanggapan manajemen\]/);
  assert.match(body, /Briefing petugas/);
  assert.match(body, /Sari/);
  assert.match(body, /1 Jul 2026/);
  // Blok baru berada sebelum tabel tanda tangan, tabel tanda tangan tetap paling akhir.
  assert.equal(JSON.stringify(lastNode(after)), JSON.stringify(signatureTable));
  const headingsBeforeSig = (after.content as any[]).slice(0, -1).filter((n) => n.type === "heading");
  assert.equal(headingsBeforeSig[headingsBeforeSig.length - 1].content[0].text, "12. Action Plan");
});

test("applyDraftToDocJson pada dokumen kosong membuat blok template bernomor 1-6 lengkap dengan placeholder", () => {
  const emptyDoc = { type: "doc", content: [signatureTable] };
  const emptyDraft: FindingDraftLike = {
    title: "Temuan manual baru", kategori: "", cause: "", impact: "", risk_level: "",
    recommendation: "", management_response: "", action_plan: "", pic_name: "", target_date: "",
  };
  const after = applyDraftToDocJson(emptyDoc, emptyDraft, 0);
  assert.deepEqual(headingTexts(after), [
    "1. Temuan Audit", "2. Faktor Penyebab", "3. Indikasi Risiko",
    "4. Rekomendasi", "5. Tanggapan Manajemen", "6. Action Plan",
  ]);
  const body = JSON.stringify(after);
  assert.match(body, /Temuan manual baru/);
  assert.match(body, /\[Faktor penyebab\]/);
  assert.match(body, /\[Tindakan\]/);
  assert.match(body, /\[PIC\]/);
  assert.match(body, /\[Target selesai\]/);
  assert.equal(JSON.stringify(lastNode(after)), JSON.stringify(signatureTable));
});

test("applyDraftToDocJson mempertahankan gaya template lama tanpa nomor subbagian", () => {
  const plainDoc = {
    type: "doc",
    content: [
      heading("1. Temuan Audit"),
      para("Judul satu"),
      heading("Faktor Penyebab"),
      para("Sebab satu"),
      heading("Action Plan"),
      { type: "table", content: [row(["No", "Tindakan", "PIC", "Target Selesai", "Status"]), row(["1", "-", "-", "-", "[Status]"])] },
      signatureTable,
    ],
  };
  const after = applyDraftToDocJson(plainDoc, { ...draft, title: "Judul dua" }, 1);
  assert.deepEqual(headingTexts(after), [
    "1. Temuan Audit", "Faktor Penyebab", "Action Plan",
    "2. Temuan Audit", "Faktor Penyebab", "Indikasi Risiko", "Rekomendasi", "Tanggapan Manajemen", "Action Plan",
  ]);
  assert.equal(JSON.stringify(lastNode(after)), JSON.stringify(signatureTable));
});

test("removeBlockFromDocJson menghapus blok temuan kedua dan menyisakan tanda tangan", () => {
  const draft2: FindingDraftLike = { ...draft, title: "Temuan kedua", action_plan: "", pic_name: "", target_date: "" };
  const withTwo = applyDraftToDocJson(numberedTemplateDoc, draft2, 1);
  const removed = removeBlockFromDocJson(withTwo, 1);
  assert.equal(JSON.stringify(lastNode(removed)), JSON.stringify(signatureTable));
  const body = JSON.stringify(removed);
  assert.doesNotMatch(body, /Temuan kedua/);
  assert.match(body, /1\. Temuan Audit/);
});

test("applyDraftToDocJson tidak menyentuh tabel info/narasi pada dokumen format lengkap", () => {
  const fullDoc = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [text("LAPORAN HASIL AUDIT")] },
      para("INTERNAL USE ONLY"),
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [para("Judul Audit")] }, cell("GENERAL AUDIT PT. CBU")] },
          { type: "tableRow", content: [{ type: "tableHeader", content: [para("No. Dokumen")] }, cell("ST-001/IA/DS")] },
        ],
      },
      heading("Dasar Pemeriksaan"),
      para("Surat Tugas No. ST-001/IA/DS"),
      heading("Overview"),
      para("Pemeriksaan dilakukan atas 1 temuan."),
      ...(numberedTemplateDoc.content as any[]).slice(2),
    ],
  };
  const after = applyDraftToDocJson(fullDoc, draft, 0);
  const body = JSON.stringify(after);
  assert.match(body, /GENERAL AUDIT PT\. CBU/);
  assert.match(body, /ST-001\/IA\/DS/);
  assert.match(body, /Pemisahan area bahan baku tidak jelas/);
  assert.doesNotMatch(body, /Faktor Penyebab: /, "tidak membuat format label lama");
  const headings = headingTexts(after);
  assert.equal(headings[0], "LAPORAN HASIL AUDIT");
  assert.equal(headings[1], "Dasar Pemeriksaan");
  assert.equal(headings[2], "Overview");
  assert.equal(JSON.stringify(lastNode(after)), JSON.stringify(signatureTable));
});
