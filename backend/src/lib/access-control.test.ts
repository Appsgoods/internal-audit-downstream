import test from "node:test";
import assert from "node:assert/strict";
import { delegationScopeMatches, isJobLevel, jobLevel, isManager, isAdminSystem, canonicalRole, canAuditContent } from "./access-control.ts";

test("jobLevel memakai kolom tersimpan atau fallback role lama", () => {
  assert.equal(jobLevel({ role: "Admin" }), "manager");
  assert.equal(jobLevel({ role: "PIC" }), "pic");
  assert.equal(jobLevel({ role: "Auditor" }), "staff");
  assert.equal(jobLevel({ role: "Auditor", job_level: "supervisor" }), "supervisor");
  assert.equal(jobLevel({ role: "Admin", job_level: "admin" }), "admin");
  assert.equal(jobLevel(null), "staff");
});

test("isJobLevel hanya menerima level dikenal", () => {
  assert.equal(isJobLevel("manager"), true);
  assert.equal(isJobLevel("direktur"), false);
  assert.equal(isJobLevel(null), false);
});

test("isManager/isAdminSystem: Admin Sistem berwenang penuh (akun dewa)", () => {
  assert.equal(isManager({ role: "Admin", job_level: "manager" }), true);
  assert.equal(isManager({ role: "Admin", job_level: "admin" }), true);
  assert.equal(isAdminSystem({ role: "Admin", job_level: "admin" }), true);
});

test("delegationScopeMatches mendukung scope all, exact, dan daftar", () => {
  assert.equal(delegationScopeMatches("final_approval"), true);
  assert.equal(delegationScopeMatches("all"), true);
  assert.equal(delegationScopeMatches("final_approval,penutupan"), true);
  assert.equal(delegationScopeMatches("penutupan"), false);
  assert.equal(delegationScopeMatches("sign_lha", "sign_lha"), true);
  assert.equal(delegationScopeMatches("approve_closure", "sign_lha"), false);
  assert.equal(delegationScopeMatches("final_approval", "sign_lha"), true, "scope lama final_approval mencakup semua final");
});

test("canonicalRole memetakan kolom baru dan fallback lama", () => {
  assert.equal(canonicalRole({ id: "1", role: "Auditor", job_level: "staff" }), "staff_auditor");
  assert.equal(canonicalRole({ id: "1", role: "Auditor", canonical_role: "supervisor" }), "supervisor");
  assert.equal(canonicalRole({ id: "1", role: "PIC", job_level: "pic" }), "auditee_pic");
  assert.equal(canonicalRole({ id: "1", role: "Admin", job_level: "admin" }), "admin");
  assert.equal(canonicalRole({ id: "1", role: "Admin", job_level: "manager" }), "manager");
});

test("canAuditContent untuk staff/supervisor/manager/admin", () => {
  assert.equal(canAuditContent({ id: "1", role: "Auditor", job_level: "staff" }), true);
  assert.equal(canAuditContent({ id: "1", role: "Admin", job_level: "admin" }), true);
  assert.equal(canAuditContent({ id: "1", role: "PIC", job_level: "pic" }), false);
  assert.equal(canAuditContent(null), false);
});
