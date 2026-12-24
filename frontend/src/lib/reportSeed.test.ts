import test from "node:test";
import assert from "node:assert/strict";
import { buildSeedHtmlFromHeader } from "./reportSeed.ts";

test("buildSeedHtmlFromHeader mengisi tabel info dan narasi dari header", () => {
  const html = buildSeedHtmlFromHeader({
    audit_title: "Audit Gudang <Utama>",
    nomor_laporan: "IA-1",
    periode: "Jan 2026",
    dasar: "Surat Tugas 1\n- poin dua",
    scope: "Area gudang",
  });
  assert.match(html, /Audit Gudang &lt;Utama&gt;/);
  assert.match(html, /IA-1/);
  assert.match(html, /Dasar Pemeriksaan/);
  assert.match(html, /Surat Tugas 1/);
  assert.match(html, /poin dua/);
  assert.match(html, /Ruang Lingkup/);
  assert.match(html, /1\. Temuan Audit/);
  assert.match(html, /6\. Action Plan/);
});

test("buildSeedHtmlFromHeader kosong untuk header kosong", () => {
  assert.equal(buildSeedHtmlFromHeader(null), "");
  assert.equal(buildSeedHtmlFromHeader(undefined), "");
});
