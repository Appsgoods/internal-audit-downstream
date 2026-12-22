import test from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import {
  ANALYTICS_TEMPLATE_LABELS,
  ANALYTICS_TEMPLATE_TYPES,
  analyticsTemplateFilename,
  buildAnalyticsTemplate,
  isAnalyticsTemplateType,
} from "./analytics-templates.ts";
import { analyzeRows, type AnalyticsCell } from "./analytics.ts";

const NOW = new Date("2026-06-15T00:00:00.000Z");

test("setiap template Excel valid, punya sheet Data & Petunjuk, dan memicu red flag", () => {
  for (const type of ANALYTICS_TEMPLATE_TYPES) {
    const template = buildAnalyticsTemplate(type, NOW);
    assert.equal(template.filename, analyticsTemplateFilename(type));
    assert.equal(template.datasetType, type);
    assert.equal(template.label, ANALYTICS_TEMPLATE_LABELS[type]);

    const workbook = XLSX.read(template.buffer, { type: "array", cellDates: true });
    assert.deepEqual(workbook.SheetNames, ["Data", "Petunjuk"], `${type}: sheet pertama Data, kedua Petunjuk`);

    const dataSheet = workbook.Sheets.Data;
    const rows = XLSX.utils.sheet_to_json(dataSheet, { header: 1, defval: null, raw: true }) as AnalyticsCell[][];
    const result = analyzeRows(rows, undefined, NOW);
    assert.equal(result.dataset_type, type, `${type}: jenis dataset dikenali dari header template`);
    assert.ok(result.flagged.length > 0, `${type}: baris contoh harus memicu minimal satu red flag`);

    const guideSheet = workbook.Sheets.Petunjuk;
    const guideText = XLSX.utils.sheet_to_json(guideSheet, { header: 1, defval: "", raw: false })
      .flat().join(" ");
    assert.match(guideText, /Petunjuk Pengisian/);
  }
});

test("isAnalyticsTemplateType hanya menerima jenis yang dikenal", () => {
  assert.equal(isAnalyticsTemplateType("lembur"), true);
  assert.equal(isAnalyticsTemplateType("lainnya"), false);
  assert.equal(isAnalyticsTemplateType(null), false);
  assert.equal(Object.keys(ANALYTICS_TEMPLATE_LABELS).length, ANALYTICS_TEMPLATE_TYPES.length);
});
