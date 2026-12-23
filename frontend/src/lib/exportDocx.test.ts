import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { buildDocxFromTiptap } from "./exportDocx.ts";

test("buildDocxFromTiptap menghasilkan docx valid berisi teks, mark, dan tabel", async () => {
  const blob = await buildDocxFromTiptap({
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "LAPORAN HASIL AUDIT" }] },
      { type: "paragraph", content: [{ type: "text", text: "Tebal", marks: [{ type: "bold" }] }, { type: "text", text: " biasa" }] },
      { type: "table", content: [
        { type: "tableRow", content: [
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "No" }] }] },
          { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Tindakan" }] }] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] },
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Perbaiki" }] }] },
        ] },
      ] },
    ],
  });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file("word/document.xml")?.async("string");
  assert.ok(xml);
  assert.match(xml, /LAPORAN HASIL AUDIT/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /<w:tbl>/);
  assert.match(xml, /Perbaiki/);
  assert.ok(zip.file("[Content_Types].xml"));
});

test("rowspan menghasilkan vMerge restart dan continuation", async () => {
  const blob = await buildDocxFromTiptap({
    type: "doc",
    content: [{
      type: "table",
      content: [
        { type: "tableRow", content: [
          { type: "tableCell", attrs: { rowspan: 2 }, content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
        ] },
        { type: "tableRow", content: [
          { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "C" }] }] },
        ] },
      ],
    }],
  });
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xml = await zip.file("word/document.xml")?.async("string");
  assert.ok(xml);
  assert.match(xml, /<w:vMerge w:val="restart"\/>/);
  assert.match(xml, /<w:vMerge\/>/);
  assert.match(xml, />C</);
});
