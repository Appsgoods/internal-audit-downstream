import test from "node:test";
import assert from "node:assert/strict";
import { effectiveRole, isReadOnly } from "./roles.ts";

test("isReadOnly hanya untuk access_mode readonly", () => {
  assert.equal(isReadOnly({ access_mode: "readonly" }), true);
  assert.equal(isReadOnly({ access_mode: "normal" }), false);
  assert.equal(isReadOnly(null), false);
});

test("effectiveRole menampilkan Manajemen untuk akun read-only", () => {
  assert.equal(effectiveRole({ role: "Auditor", access_mode: "readonly" }), "Manajemen");
  assert.equal(effectiveRole({ role: "Auditor", access_mode: "normal" }), "Auditor");
  assert.equal(effectiveRole({ role: "Admin" }), "Admin");
});
