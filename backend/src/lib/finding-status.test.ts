import test from "node:test";
import assert from "node:assert/strict";
import { deriveFindingStatus, getActionPlanNotificationKind } from "./finding-status.ts";

test("deriveFindingStatus keeps finding in Menunggu Verifikasi when all plans are Terverifikasi", () => {
  const status = deriveFindingStatus(
    { total: 2, verified: 2, returned: 0, waiting: 0, in_progress: 0 },
    "Menunggu Verifikasi"
  );
  assert.equal(status, "Menunggu Verifikasi");
});

test("deriveFindingStatus preserves Closed if finding was already Closed", () => {
  const status = deriveFindingStatus(
    { total: 1, verified: 1, returned: 0, waiting: 0, in_progress: 0 },
    "Closed"
  );
  assert.equal(status, "Closed");
});

test("deriveFindingStatus prioritizes returned, waiting, then progress/partial verification", () => {
  assert.equal(
    deriveFindingStatus({ total: 2, verified: 1, returned: 1, waiting: 0, in_progress: 0 }, "In Progress"),
    "Perlu Perbaikan"
  );
  assert.equal(
    deriveFindingStatus({ total: 2, verified: 1, returned: 0, waiting: 1, in_progress: 0 }, "In Progress"),
    "Menunggu Verifikasi"
  );
  assert.equal(
    deriveFindingStatus({ total: 2, verified: 1, returned: 0, waiting: 0, in_progress: 0 }, "Open"),
    "In Progress"
  );
  assert.equal(
    deriveFindingStatus({ total: 1, verified: 0, returned: 0, waiting: 0, in_progress: 0 }, "Open"),
    "Open"
  );
});

test("getActionPlanNotificationKind does not send RETURNED when PIC clicks Mulai / Proses", () => {
  assert.equal(getActionPlanNotificationKind(true, "Jalan"), null);
  assert.equal(getActionPlanNotificationKind(true, "Selesai"), "SUBMISSION");
  assert.equal(getActionPlanNotificationKind(false, "Terverifikasi"), "VERIFIED");
  assert.equal(getActionPlanNotificationKind(false, "Perlu Perbaikan"), "RETURNED");
});
