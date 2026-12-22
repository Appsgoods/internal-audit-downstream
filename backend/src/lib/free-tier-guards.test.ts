import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Penjaga free-tier: gagal bila pola mahal (XLSX/PDF di Worker, binding KV/DO/
// Queue/AI, log per request, dashboard tanpa stats) muncul lagi.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("Worker tidak memakai XLSX/PDF generator di jalur server", () => {
  for (const rel of ["../routes/findings-import.ts", "../routes/analytics.ts", "./analytics-templates.ts"]) {
    const source = read(rel);
    assert.doesNotMatch(source, /from "xlsx"/, `${rel} mengimpor xlsx`);
    assert.doesNotMatch(source, /from "pdf/i, `${rel} mengimpor PDF library`);
  }
});

test("binding wrangler hanya D1 + R2 (tanpa KV/DO/Queue/Images/AI)", () => {
  const toml = read("../../wrangler.toml");
  for (const forbidden of ["kv_namespaces", "durable_objects", "queues", "[[ai]]", "[ai]", "images"]) {
    assert.equal(toml.includes(forbidden), false, `wrangler.toml memuat binding terlarang: ${forbidden}`);
  }
  assert.match(toml, /\[\[d1_databases\]\]/);
  assert.match(toml, /\[\[r2_buckets\]\]/);
});

test("dashboard membaca dashboard_stats dan Cache API", () => {
  const dashboard = read("../routes/dashboard.ts");
  assert.match(dashboard, /dashboard_stats/);
  assert.match(dashboard, /cacheGetJson/);
  assert.match(dashboard, /cachePutJson/);
});

test("middleware tidak menulis log JSON untuk setiap request", () => {
  const index = read("../index.ts");
  assert.match(index, /status >= 500 \|\| ms > 1000/);
});

test("definisi overdue konsisten di filter, dashboard, dan stats", () => {
  assert.match(read("../routes/findings.ts"), /f\.status IN \('Open', 'In Progress'\)/);
  assert.match(read("../routes/dashboard.ts"), /f\.status IN \('Open', 'In Progress'\)/);
  assert.match(read("./dashboard-stats.ts"), /status IN \('Open', 'In Progress'\)/);
});
