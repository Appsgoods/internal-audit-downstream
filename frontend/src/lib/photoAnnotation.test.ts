import test from "node:test";
import assert from "node:assert/strict";
import { arrowHeadPoints, normalizeRect } from "./photoAnnotation.ts";

test("normalizeRect selalu menghasilkan lebar/tinggi positif", () => {
  assert.deepEqual(normalizeRect({ x: 10, y: 20 }, { x: 4, y: 5 }), { x: 4, y: 5, w: 6, h: 15 });
  assert.deepEqual(normalizeRect({ x: 4, y: 5 }, { x: 10, y: 20 }), { x: 4, y: 5, w: 6, h: 15 });
});

test("arrowHeadPoints membentuk segitiga di ujung panah", () => {
  const points = arrowHeadPoints(0, 0, 100, 0, 10);
  assert.equal(points.length, 3);
  assert.deepEqual(points[0], { x: 100, y: 0 });
  // simetris terhadap sumbu panah
  assert.ok(Math.abs(points[1].y + points[2].y) < 1e-9);
  assert.ok(points[1].x < 100 && points[2].x < 100);
});
