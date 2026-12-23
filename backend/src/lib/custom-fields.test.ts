import test from "node:test";
import assert from "node:assert/strict";
import { mergeFieldLists, normalizeFieldList, parseCustomFieldsJson, validateCustomField, validateCustomValues } from "./custom-fields.ts";

test("validateCustomField menegakkan kunci, tipe, satuan numerik, dan opsi dropdown", () => {
  assert.equal(validateCustomField({ key: "Jumlah", label: "Jumlah" }).field, null);
  assert.equal(validateCustomField({ key: "jumlah", label: "Jumlah", type: "number" }).errors.length > 0, true, "numerik tanpa satuan ditolak");
  assert.equal(validateCustomField({ key: "status_x", label: "Status", type: "dropdown" }).errors.length > 0, true, "dropdown tanpa opsi ditolak");
  const ok = validateCustomField({ key: "realisasi", label: "Realisasi", type: "currency", unit: "Rp", required: true });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.field?.type, "currency");
});

test("normalizeFieldList menolak kunci duplikat", () => {
  const { fields, errors } = normalizeFieldList([
    { key: "a", label: "A", type: "text" },
    { key: "a", label: "A lagi", type: "text" },
  ]);
  assert.equal(fields.length, 1);
  assert.match(errors.join(";"), /duplikat/);
});

test("mergeFieldLists menonaktifkan kolom yang dihilangkan, bukan menghapusnya", () => {
  const existing = parseCustomFieldsJson(JSON.stringify([
    { key: "lama", label: "Lama", type: "text", is_active: true },
    { key: "tetap", label: "Tetap", type: "text", is_active: true },
  ]));
  const merged = mergeFieldLists(existing, [{ key: "tetap", label: "Tetap Baru", type: "number", unit: "pcs" }]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((f) => f.key === "lama")?.is_active, false);
  assert.equal(merged.find((f) => f.key === "tetap")?.label, "Tetap Baru");
});

test("validateCustomValues memeriksa tipe dan required", () => {
  const defs = parseCustomFieldsJson(JSON.stringify([
    { key: "anggaran", label: "Anggaran", type: "currency", unit: "Rp", required: true, is_active: true },
    { key: "pencapaian", label: "Pencapaian", type: "percent", unit: "%", is_active: true },
    { key: "status", label: "Status", type: "dropdown", options: ["Selesai", "Proses"], is_active: true },
  ]));
  assert.match(validateCustomValues({}, defs, { requireRequired: true }).join(";"), /wajib diisi/);
  assert.match(validateCustomValues({ anggaran: "bukan angka" }, defs).join(";"), /harus berupa angka/);
  assert.match(validateCustomValues({ anggaran: 10, status: "Lainnya" }, defs).join(";"), /salah satu opsi/);
  assert.deepEqual(validateCustomValues({ anggaran: 1000, pencapaian: 85, status: "Selesai" }, defs), []);
});
