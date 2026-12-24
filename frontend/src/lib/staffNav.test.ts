import test from "node:test";
import assert from "node:assert/strict";
import { STAFF_NAV } from "./staffNav.ts";
import { usesStaffSidebar } from "./roles.ts";

test("menu Staff berisi 8 menu inti berbahasa Indonesia", () => {
  const actual = STAFF_NAV.map((item) => ({
    label: item.label,
    href: item.search ? `${item.to}?${item.search}` : item.to,
  }));
  assert.deepEqual(actual, [
    { label: "Dashboard", href: "/" },
    { label: "Temuan", href: "/findings" },
    { label: "Import Temuan", href: "/findings/import" },
    { label: "Penugasan Audit", href: "/penugasan" },
    { label: "Tanda Tangan", href: "/tanda-tangan" },
    { label: "Laporan", href: "/laporan" },
    { label: "Tindak Lanjut", href: "/findings?status=open" },
    { label: "Pengaturan", href: "/profil-auditor" },
  ]);
});

test("menu Staff tidak memuat menu administratif atau label Inggris lama", () => {
  const paths = new Set(STAFF_NAV.map((item) => item.to));
  for (const hidden of ["/admin", "/audit-logs", "/report-format", "/templates", "/analytics"]) {
    assert.equal(paths.has(hidden), false, `menu administratif tidak boleh muncul untuk Staff: ${hidden}`);
  }
  const labels = STAFF_NAV.map((item) => item.label);
  assert.equal(labels.includes("Report"), false);
  assert.equal(labels.includes("Followup"), false);
  assert.equal(labels.includes("Admin"), false);
  assert.equal(labels.includes("Jejak Audit"), false);
  assert.equal(labels.includes("Format Laporan Audit"), false);
  assert.equal(labels.includes("Template Audit"), false);
});

test("sidebar ringkas hanya untuk Staff Internal Audit non-readonly", () => {
  assert.equal(usesStaffSidebar({ role: "Auditor", job_level: "staff" }), true);
  assert.equal(usesStaffSidebar({ role: "Auditor", canonical_role: "staff_auditor" }), true);
  assert.equal(usesStaffSidebar({ role: "Auditor", canonical_role: "supervisor" }), false);
  assert.equal(usesStaffSidebar({ role: "Auditor", canonical_role: "manager" }), false);
  assert.equal(usesStaffSidebar({ role: "Admin", job_level: "admin", canonical_role: "admin" }), false);
  assert.equal(usesStaffSidebar({ role: "PIC", job_level: "pic" }), false);
  assert.equal(usesStaffSidebar({ role: "Auditor", job_level: "staff", access_mode: "readonly" }), false);
});
