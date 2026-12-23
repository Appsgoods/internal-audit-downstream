import test from "node:test";
import assert from "node:assert/strict";
import { diffLines } from "./textDiff.ts";

test("diffLines menandai baris sama, dihapus, dan ditambah", () => {
  const diff = diffLines("A\nB\nC", "A\nC\nD");
  assert.deepEqual(diff.filter((d) => d.type === "same").map((d) => d.text), ["A", "C"]);
  assert.deepEqual(diff.filter((d) => d.type === "remove").map((d) => d.text), ["B"]);
  assert.deepEqual(diff.filter((d) => d.type === "add").map((d) => d.text), ["D"]);
});

test("diffLines identik menghasilkan semua same", () => {
  const diff = diffLines("X\nY", "X\nY");
  assert.equal(diff.every((d) => d.type === "same"), true);
});
