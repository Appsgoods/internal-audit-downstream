import test from "node:test";
import assert from "node:assert/strict";
import {
  INDUSTRY_PACKS,
  isIndustryPackId,
  isMasterKind,
  sanitizeMasterItemInput,
} from "./master-items.ts";

test("master kinds cover the editable Step-1 categories", () => {
  for (const kind of ["cabang", "departemen", "jabatan", "area_audit", "kategori_temuan", "tingkat_risiko", "status_temuan", "status_followup"]) {
    assert.equal(isMasterKind(kind), true, kind);
  }
  assert.equal(isMasterKind("pt"), false);
  assert.equal(isMasterKind(undefined), false);
});

test("sanitizeMasterItemInput trims, uppercases code, validates limits", () => {
  const ok = sanitizeMasterItemInput({ nama: "  Gudang  Utara ", kode: "gdu-01", deskripsi: "Area\n audit", is_active: false, sort_order: "20" });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.data.nama, "Gudang Utara");
  assert.equal(ok.data.kode, "GDU-01");
  assert.equal(ok.data.is_active, false);
  assert.equal(ok.data.sort_order, 20);

  assert.match(sanitizeMasterItemInput({}).errors.join(" "), /wajib diisi/);
  assert.match(sanitizeMasterItemInput({ nama: "x".repeat(121) }).errors.join(" "), /Nama wajib/);
  assert.match(sanitizeMasterItemInput({ nama: "A", sort_order: -1 }).errors.join(" "), /Urutan/);
});

test("every industry pack seeds the shared status and risk sets", () => {
  for (const packId of Object.keys(INDUSTRY_PACKS)) {
    assert.equal(isIndustryPackId(packId), true);
    const pack = INDUSTRY_PACKS[packId as keyof typeof INDUSTRY_PACKS];
    const kinds = new Set(pack.items.map((i) => i.kind));
    assert.equal(kinds.has("tingkat_risiko"), true, packId);
    assert.equal(kinds.has("status_temuan"), true, packId);
    assert.equal(kinds.has("status_followup"), true, packId);
    assert.equal(pack.items.length > 15, true, packId);
  }
  assert.equal(isIndustryPackId("farmasi"), false);
});
