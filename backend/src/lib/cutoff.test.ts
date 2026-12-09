import test from "node:test";
import assert from "node:assert/strict";
import { getCutoffWindow, getJakartaDateParts, previousPeriod } from "./cutoff.ts";

test("cutoff window uses end-of-month 23:59:59.999 WIB", () => {
  const w = getCutoffWindow("2026-04");
  assert.equal(w.periodStart, "2026-04-01");
  assert.equal(w.periodEnd, "2026-04-30");
  assert.equal(w.cutoffEnd, "2026-04-30T16:59:59.999Z");
});

test("handles January to previous December", () => {
  assert.equal(previousPeriod(2026, 1), "2025-12");
});

test("handles leap-year February", () => {
  const w = getCutoffWindow("2028-02");
  assert.equal(w.periodEnd, "2028-02-29");
  assert.equal(w.cutoffEnd, "2028-02-29T16:59:59.999Z");
});

test("Jakarta date parts map UTC cron time to WIB day", () => {
  // 2026-04-30 17:00:00 UTC == 2026-05-01 00:00:00 WIB
  const p = getJakartaDateParts(new Date("2026-04-30T17:00:00.000Z"));
  assert.deepEqual(p, { year: 2026, month: 5, day: "01" });
});
