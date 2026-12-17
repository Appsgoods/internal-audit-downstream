import test from "node:test";
import assert from "node:assert/strict";
import { renderTemplateText, templateLinesToChecklist } from "./template-render.ts";

test("renderTemplateText fills known placeholders and keeps unknown ones", () => {
  const out = renderTemplateText("Halo {{ nama }}, perusahaan {{perusahaan}}, bebas {{tidak_ada}}", {
    nama: "Budi",
    perusahaan: "PT Contoh",
  });
  assert.equal(out, "Halo Budi, perusahaan PT Contoh, bebas {{tidak_ada}}");
});

test("templateLinesToChecklist strips bullets and numbering", () => {
  const items = templateLinesToChecklist("- Uji sampel piutang\n1. Periksa aging\n2) Telusuri penerimaan kas\n\nTujuan: umum");
  assert.deepEqual(items, ["Uji sampel piutang", "Periksa aging", "Telusuri penerimaan kas", "Tujuan: umum"]);
});
