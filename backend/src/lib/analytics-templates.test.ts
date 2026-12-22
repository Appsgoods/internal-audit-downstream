import test from "node:test";
import assert from "node:assert/strict";
import {
  ANALYTICS_TEMPLATE_LABELS,
  ANALYTICS_TEMPLATE_TYPES,
  analyticsTemplateFilename,
  buildAnalyticsTemplateSpec,
  isAnalyticsTemplateType,
} from "./analytics-templates.ts";
import { analyzeRows } from "./analytics.ts";

const NOW = new Date("2026-06-15T00:00:00.000Z");

test("setiap spesifikasi template memicu red flag dan menyertakan petunjuk", () => {
  for (const type of ANALYTICS_TEMPLATE_TYPES) {
    const spec = buildAnalyticsTemplateSpec(type, NOW);
    assert.equal(spec.filename, analyticsTemplateFilename(type));
    assert.equal(spec.type, type);
    assert.equal(spec.label, ANALYTICS_TEMPLATE_LABELS[type]);
    assert.ok(spec.rows.length > 1, `${type}: template punya header + baris contoh`);

    const result = analyzeRows(spec.rows, undefined, NOW);
    assert.equal(result.dataset_type, type, `${type}: jenis dataset dikenali dari header template`);
    assert.ok(result.flagged.length > 0, `${type}: baris contoh harus memicu minimal satu red flag`);

    const guideText = spec.guide.flat().join(" ");
    assert.match(guideText, /Petunjuk Pengisian/);
    assert.match(guideText, /Template/);
  }
});

test("isAnalyticsTemplateType hanya menerima jenis yang dikenal", () => {
  assert.equal(isAnalyticsTemplateType("lembur"), true);
  assert.equal(isAnalyticsTemplateType("lainnya"), false);
  assert.equal(isAnalyticsTemplateType(null), false);
  assert.equal(Object.keys(ANALYTICS_TEMPLATE_LABELS).length, ANALYTICS_TEMPLATE_TYPES.length);
});
