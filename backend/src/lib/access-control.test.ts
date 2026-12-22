import test from "node:test";
import assert from "node:assert/strict";
import { delegationScopeMatches, isJobLevel, jobLevel, isManager, isAdminSystem } from "./access-control.ts";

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

test("isManager/isAdminSystem membedakan Manager dari Admin Sistem", () => {
  assert.equal(isManager({ role: "Admin", job_level: "manager" }), true);
  assert.equal(isManager({ role: "Admin", job_level: "admin" }), false);
  assert.equal(isAdminSystem({ role: "Admin", job_level: "admin" }), true);
});

test("delegationScopeMatches mendukung scope all, exact, dan daftar", () => {
  assert.equal(delegationScopeMatches("final_approval"), true);
  assert.equal(delegationScopeMatches("all"), true);
  assert.equal(delegationScopeMatches("final_approval,penutupan"), true);
  assert.equal(delegationScopeMatches("penutupan"), false);
});
