import test from "node:test";
import assert from "node:assert/strict";
import { parseCsvText } from "./csv.ts";

test("parseCsvText parses plain rows and trims final newline", () => {
  assert.deepEqual(parseCsvText("nama,kode\nOperasional,OPS\nKeuangan,KEU\n"), [
    ["nama", "kode"],
    ["Operasional", "OPS"],
    ["Keuangan", "KEU"],
  ]);
});

test("parseCsvText handles quoted commas, escaped quotes, CRLF and BOM", () => {
  const text = "\uFEFFnama,deskripsi\r\n\"PT Maju, Cabang Timur\",\"Berkata \"\"halo\"\"\"\r\nKedua,polos";
  assert.deepEqual(parseCsvText(text), [
    ["nama", "deskripsi"],
    ["PT Maju, Cabang Timur", 'Berkata "halo"'],
    ["Kedua", "polos"],
  ]);
});

test("parseCsvText drops blank rows", () => {
  assert.deepEqual(parseCsvText("a,b\n\n,\nc,d\n"), [
    ["a", "b"],
    ["c", "d"],
  ]);
  assert.deepEqual(parseCsvText(""), []);
});
