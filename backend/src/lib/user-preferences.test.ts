import test from "node:test";
import assert from "node:assert/strict";
import { PREFERENCE_DEFAULTS, rowToPreferences, sanitizePreferences } from "./user-preferences.ts";

test("sanitizePreferences hanya menerima seksi/field yang dikenal", () => {
  const patch = sanitizePreferences({
    hidden_sections: ["kpi", "tidak-ada", "kpi", "cutoff"],
    compact_mode: 1,
    show_advanced_filters: true,
    sidebar_accordion_state: { perencanaan: true, bukan_grup: true },
    field_liar: "abaikan",
  });
  assert.deepEqual(patch.hidden_sections, ["kpi", "cutoff"]);
  assert.equal(patch.compact_mode, true);
  assert.equal(patch.show_advanced_filters, true);
  assert.deepEqual(patch.sidebar_accordion_state, { perencanaan: true });
  assert.equal("field_liar" in patch, false);
});

test("rowToPreferences mem-parse JSON D1 dan mengabaikan nilai rusak", () => {
  const prefs = rowToPreferences({
    hidden_sections: '["kpi","bogus"]',
    compact_mode: 1,
    collapsed_sidebar: 0,
    default_view_findings: "overdue",
    show_advanced_filters: 0,
    sidebar_accordion_state: '{"pelaksanaan":true,"bogus":true}',
  });
  assert.deepEqual(prefs.hidden_sections, ["kpi"]);
  assert.equal(prefs.compact_mode, true);
  assert.equal(prefs.collapsed_sidebar, false);
  assert.equal(prefs.default_view_findings, "overdue");
  assert.deepEqual(prefs.sidebar_accordion_state, { pelaksanaan: true });

  const broken = rowToPreferences({ hidden_sections: "{bukan json", sidebar_accordion_state: "[]" });
  assert.deepEqual(broken.hidden_sections, []);
  assert.deepEqual(broken.sidebar_accordion_state, {});
  assert.deepEqual(rowToPreferences(null), PREFERENCE_DEFAULTS);
});
