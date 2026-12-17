import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MENU_PERMISSIONS,
  MENU_KEYS,
  menuKeyForPath,
  permissionRoleFor,
  sanitizeMenuMatrix,
} from "./menu-permissions.ts";

test("defaults: PIC terbatas, Manajemen tidak bisa import, Admin di luar matrix", () => {
  assert.equal(DEFAULT_MENU_PERMISSIONS.PIC.import, false);
  assert.equal(DEFAULT_MENU_PERMISSIONS.PIC.dashboard, true);
  assert.equal(DEFAULT_MENU_PERMISSIONS.Manajemen.import, false);
  assert.equal(DEFAULT_MENU_PERMISSIONS.Manajemen.reports, true);
  assert.equal(DEFAULT_MENU_PERMISSIONS.Auditor.admin, false);
  assert.equal(permissionRoleFor("Admin", "normal"), null);
  assert.equal(permissionRoleFor("Auditor", "readonly"), "Manajemen");
  assert.equal(permissionRoleFor("PIC", "normal"), "PIC");
});

test("sanitizeMenuMatrix keeps only known booleans, fills defaults", () => {
  const m = sanitizeMenuMatrix({ PIC: { import: true, tidakDikenal: true }, Hacker: { findings: false } });
  assert.equal(m.PIC.import, true);
  assert.equal(m.PIC.findings, true);
  assert.equal((m as any).Hacker, undefined);
  for (const key of MENU_KEYS) assert.equal(typeof m.Auditor[key], "boolean");
});

test("menuKeyForPath maps API groups", () => {
  assert.equal(menuKeyForPath("/api/findings/import"), "import");
  assert.equal(menuKeyForPath("/api/findings/123"), "findings");
  assert.equal(menuKeyForPath("/api/reports/documents"), "reports");
  assert.equal(menuKeyForPath("/api/master/items"), null);
  assert.equal(menuKeyForPath("/api/auth/me"), null);
});
