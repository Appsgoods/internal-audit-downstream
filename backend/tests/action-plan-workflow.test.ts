import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionActionPlan } from "../src/routes/action-plans";

test("PIC can advance their own action plan and resubmit requested repairs", () => {
  assert.equal(canTransitionActionPlan("PIC", "Belum Jalan", "Jalan"), true);
  assert.equal(canTransitionActionPlan("PIC", "Jalan", "Selesai"), true);
  assert.equal(canTransitionActionPlan("PIC", "Perlu Perbaikan", "Jalan"), true);
  assert.equal(canTransitionActionPlan("PIC", "Perlu Perbaikan", "Selesai"), true);
});

test("only Admin and Auditor can decide verification after PIC completion", () => {
  assert.equal(canTransitionActionPlan("Auditor", "Selesai", "Terverifikasi"), true);
  assert.equal(canTransitionActionPlan("Admin", "Selesai", "Perlu Perbaikan"), true);
  assert.equal(canTransitionActionPlan("PIC", "Selesai", "Terverifikasi"), false);
  assert.equal(canTransitionActionPlan("PIC", "Selesai", "Perlu Perbaikan"), false);
  assert.equal(canTransitionActionPlan("Auditor", "Jalan", "Terverifikasi"), false);
});

test("verified and arbitrary backward transitions are rejected", () => {
  assert.equal(canTransitionActionPlan("Admin", "Terverifikasi", "Jalan"), false);
  assert.equal(canTransitionActionPlan("PIC", "Belum Jalan", "Selesai"), false);
  assert.equal(canTransitionActionPlan("PIC", "Jalan", "Belum Jalan"), false);
});
