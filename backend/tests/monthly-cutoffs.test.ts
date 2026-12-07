import assert from "node:assert/strict";
import test from "node:test";
import { generateMonthlyCutoff, getPeriodBounds, previousMonthPeriod } from "../src/lib/monthly-cutoffs";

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

test("monthly cut-off stores added, closed, and unfinished finding totals", async () => {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      const statement = {
        sql,
        bind(...bound: unknown[]) {
          values = bound;
          return statement;
        },
        get values() { return values; },
        async first() {
          return { id: "cutoff-1", period: "2026-11", generation_status: "Final" };
        },
      };
      return statement;
    },
    async batch(batchStatements: Array<{ sql: string; values: unknown[] }>) {
      statements.push(...batchStatements);
      return [{ meta: { changes: 1 } }];
    },
  } as unknown as D1Database;

  const result = await generateMonthlyCutoff(db, "2026-11", new Date("2026-12-01T00:00:00.000Z"));
  const finalizeSql = statements.find((statement) => statement.sql.includes("UPDATE monthly_cutoffs"))?.sql || "";
  assert.equal(result.generated, true);
  assert.match(finalizeSql, /findings_added_count =/);
  assert.match(finalizeSql, /findings_closed_count =/);
  assert.match(finalizeSql, /findings_open_count =/);
  assert.match(finalizeSql, /status_at_cutoff = 'Terverifikasi'/);
});
