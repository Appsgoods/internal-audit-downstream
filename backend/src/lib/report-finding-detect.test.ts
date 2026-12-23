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

test("detectFindingDrafts memberi risiko kosong bila Indikasi Risiko tidak lengkap", () => {
  const drafts = detectFindingDrafts({
    type: "doc",
    content: [heading("Temuan tanpa risiko"), paragraph("Indikasi Risiko:"), paragraph("Faktor Penyebab: x")],
  });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].risk_level, "");
});
