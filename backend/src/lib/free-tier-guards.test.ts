import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Penjaga free-tier: gagal bila pola mahal (XLSX/PDF di Worker, binding KV/
// Queue/AI, log per request, dashboard tanpa stats) muncul lagi. Durable Object
// khusus realtime editor laporan (REPORT_COLLAB) diizinkan secara eksplisit
// atas keputusan pemilik aplikasi (Blueprint Langkah 8).

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("Worker tidak memakai XLSX/PDF generator di jalur server", () => {
  for (const rel of ["../routes/findings-import.ts"]) {
    const source = read(rel);
    assert.doesNotMatch(source, /from "xlsx"/, `${rel} mengimpor xlsx`);
    assert.doesNotMatch(source, /from "pdf/i, `${rel} mengimpor PDF library`);
  }
});

test("binding wrangler hanya D1 + R2 + DO realtime report (tanpa KV/Queue/Images/AI)", () => {
  const toml = read("../../wrangler.toml");
  for (const forbidden of ["kv_namespaces", "queues", "[[ai]]", "[ai]", "images"]) {
    assert.equal(toml.includes(forbidden), false, `wrangler.toml memuat binding terlarang: ${forbidden}`);
  }
  assert.match(toml, /\[\[d1_databases\]\]/);
  assert.match(toml, /\[\[r2_buckets\]\]/);
  assert.match(toml, /REPORT_COLLAB/);
  assert.match(toml, /ReportCollabDO/);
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
