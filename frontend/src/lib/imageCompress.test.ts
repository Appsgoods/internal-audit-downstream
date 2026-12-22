import test from "node:test";
import assert from "node:assert/strict";
import { scaledDimensions } from "./imageCompress.ts";

test("scaledDimensions membatasi sisi terpanjang tanpa mengubah rasio", () => {
  assert.deepEqual(scaledDimensions(3200, 1600, 1600), { width: 1600, height: 800 });
  assert.deepEqual(scaledDimensions(800, 400, 1600), { width: 800, height: 400 });
  assert.deepEqual(scaledDimensions(1000, 4000, 1600), { width: 400, height: 1600 });
  assert.deepEqual(scaledDimensions(0, 100), { width: 0, height: 0 });
  assert.deepEqual(scaledDimensions(Number.NaN, 100), { width: 0, height: 0 });
});
