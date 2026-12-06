import assert from "node:assert/strict";
import test from "node:test";
import { getPeriodBounds, previousMonthPeriod } from "../src/lib/monthly-cutoffs";

test("monthly cut-off periods use exact UTC calendar boundaries", () => {
  assert.deepEqual(getPeriodBounds("2024-02"), {
    period: "2024-02",
    start: "2024-02-01T00:00:00.000Z",
    end: "2024-02-29T23:59:59.999Z",
  });
  assert.equal(getPeriodBounds("2025-13"), null);
  assert.equal(getPeriodBounds("2025-2"), null);
});

test("scheduled cut-off period rolls over year boundaries in UTC", () => {
  assert.equal(previousMonthPeriod(new Date("2026-01-01T00:00:00.000Z")), "2025-12");
  assert.equal(previousMonthPeriod(new Date("2025-03-01T00:00:00.000Z")), "2025-02");
});
