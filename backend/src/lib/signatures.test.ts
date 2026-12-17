import test from "node:test";
import assert from "node:assert/strict";
import {
  buildDocumentHashInput,
  isSignatureDocType,
  sanitizeTemplateSigners,
  sha256Hex,
  summarizeDevice,
  validatePin,
} from "./signatures.ts";

test("PIN harus 6-12 digit angka", () => {
  assert.equal(validatePin("123456"), null);
  assert.equal(validatePin("123456789012"), null);
  assert.match(validatePin("12345") || "", /6–12/);
  assert.match(validatePin("12345a") || "", /6–12/);
  assert.match(validatePin(123456) || "", /6–12/);
  assert.match(validatePin("1234567890123") || "", /6–12/);
});

test("doc types terbatas pada empat dokumen internal", () => {
  assert.equal(isSignatureDocType("surat_tugas"), true);
  assert.equal(isSignatureDocType("lha"), true);
  assert.equal(isSignatureDocType("invoice"), false);
});

test("slot penandatangan template dibersihkan, diurutkan sesuai array, maks 10", () => {
  const slots = sanitizeTemplateSigners([{ jabatan: "  Manager  Operasional " }, "Kabag", "", 42]);
  assert.deepEqual(slots, [{ jabatan: "Manager Operasional" }, { jabatan: "Kabag" }]);
  assert.equal(sanitizeTemplateSigners(Array.from({ length: 15 }, (_, i) => `J${i}`)).length, 10);
  assert.deepEqual(sanitizeTemplateSigners('["Ketua Tim", {"jabatan":"Pengendali Mutu"}]'), [{ jabatan: "Ketua Tim" }, { jabatan: "Pengendali Mutu" }]);
  assert.deepEqual(sanitizeTemplateSigners(null), []);
});

test("hash dokumen deterministik dan berubah bila isi/tanda tangan berubah", async () => {
  const doc = { id: "d1", doc_type: "lha", title: "LHA QA", content: "Isi", version: 1, created_by: "u1", created_at: "2026-01-01T00:00:00.000Z" };
  const signers = [
    { user_id: "u2", user_nama: "B", jabatan: "Manager", sign_order: 2, status: "signed", signed_at: "2026-01-02T00:00:00.000Z", signature_version: "v2" },
    { user_id: "u1", user_nama: "A", jabatan: "Ketua Tim", sign_order: 1, status: "signed", signed_at: "2026-01-01T12:00:00.000Z", signature_version: "v1" },
  ];
  const input = buildDocumentHashInput(doc, signers);
  const h1 = await sha256Hex(input);
  const h2 = await sha256Hex(buildDocumentHashInput(doc, [...signers].reverse()));
  assert.equal(h1, h2, "urutan array tidak mengubah hash (diurut per sign_order)");
  assert.equal(h1.length, 64);
  const h3 = await sha256Hex(buildDocumentHashInput({ ...doc, content: "Isi berubah" }, signers));
  assert.notEqual(h1, h3);
  const h4 = await sha256Hex(buildDocumentHashInput(doc, [{ ...signers[0], status: "pending", signed_at: null }].concat(signers[1] as any)));
  assert.notEqual(h1, h4);
});

test("ringkasan device dari user-agent", () => {
  assert.equal(summarizeDevice("Mozilla/5.0 (Windows NT 10.0) Chrome/120"), "Windows · Chrome");
  assert.equal(summarizeDevice("Mozilla/5.0 (Linux; Android 14) Firefox/121"), "Android · Firefox");
  assert.equal(summarizeDevice(""), "Tidak diketahui");
});
