import test from "node:test";
import assert from "node:assert/strict";
import { fmtDateTime, waktuRelatif } from "./format.ts";

test("fmtDateTime menangani nilai kosong dan tidak valid", () => {
  assert.equal(fmtDateTime(null), "-");
  assert.equal(fmtDateTime("bukan tanggal"), "-");
  assert.match(fmtDateTime("2026-12-21T03:00:00.000Z"), /2026/);
});

test("waktuRelatif memberi label ringkas sesuai selisih waktu", () => {
  const now = Date.now();
  assert.equal(waktuRelatif(new Date(now - 5 * 1000).toISOString()), "baru saja");
  assert.equal(waktuRelatif(new Date(now - 5 * 60 * 1000).toISOString()), "5 menit lalu");
  assert.equal(waktuRelatif(new Date(now - 3 * 3600 * 1000).toISOString()), "3 jam lalu");
  assert.equal(waktuRelatif(new Date(now - 2 * 86400 * 1000).toISOString()), "2 hari lalu");
  assert.equal(waktuRelatif(undefined), "-");
});
