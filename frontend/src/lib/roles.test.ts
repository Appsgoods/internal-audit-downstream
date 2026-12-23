import test from "node:test";
import assert from "node:assert/strict";
import { canAuditContent, canonicalRole, effectiveRole, isAdminSystem, isReadOnly } from "./roles.ts";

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

test("canonicalRole memetakan kolom baru dan fallback lama", () => {
  assert.equal(canonicalRole({ role: "Auditor", job_level: "staff" }), "staff_auditor");
  assert.equal(canonicalRole({ role: "Auditor", canonical_role: "supervisor" }), "supervisor");
  assert.equal(canonicalRole({ role: "PIC", job_level: "pic" }), "auditee_pic");
  assert.equal(canonicalRole({ role: "Admin", job_level: "admin" }), "admin");
  assert.equal(canonicalRole({ role: "Admin" }), "manager");
  assert.equal(canAuditContent({ role: "Auditor", job_level: "staff" }), true);
  assert.equal(canAuditContent({ role: "Admin", job_level: "admin" }), false);
  assert.equal(canAuditContent({ role: "PIC", job_level: "pic" }), false);
  assert.equal(isAdminSystem({ role: "Admin", job_level: "admin" }), true);
});
