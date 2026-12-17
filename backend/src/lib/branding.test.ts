import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BRANDING,
  mergeBranding,
  normalizeHexColor,
  sanitizeBrandingPatch,
  sanitizeImageMeta,
  toPublicBranding,
} from "./branding.ts";

test("defaults preserve the built-in IA-DS branding", () => {
  assert.equal(DEFAULT_BRANDING.app_name, "IA-DS");
  assert.equal(DEFAULT_BRANDING.logo, null);
  assert.equal(DEFAULT_BRANDING.app_background_color, "");
});

test("sanitizeBrandingPatch trims text and rejects empty app name", () => {
  const ok = sanitizeBrandingPatch({ app_name: "  AuditKU ", company_name: " PT Contoh  Nusantara " });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.patch.app_name, "AuditKU");
  assert.equal(ok.patch.company_name, "PT Contoh Nusantara");

  const empty = sanitizeBrandingPatch({ app_name: "   " });
  assert.match(empty.errors.join(" "), /wajib diisi/);
  assert.equal(empty.patch.app_name, undefined);
});

test("sanitizeBrandingPatch enforces length limits and ignores unknown fields", () => {
  const long = sanitizeBrandingPatch({ app_name: "x".repeat(61), injected: "evil" });
  assert.match(long.errors.join(" "), /maksimal 60/);
  assert.equal((long.patch as Record<string, unknown>).injected, undefined);
  assert.deepEqual(sanitizeBrandingPatch(null).errors, ["Data branding tidak valid"]);
});

test("background color accepts hex, expands shorthand, and can be cleared", () => {
  assert.equal(normalizeHexColor("#F2F6FA"), "#f2f6fa");
  assert.equal(normalizeHexColor("#abc"), "#aabbcc");
  assert.equal(normalizeHexColor("red"), null);
  assert.equal(normalizeHexColor("#12345"), null);

  const cleared = sanitizeBrandingPatch({ app_background_color: "" });
  assert.equal(cleared.patch.app_background_color, "");
  const bad = sanitizeBrandingPatch({ app_background_color: "bukan-warna" });
  assert.match(bad.errors.join(" "), /hex/);
});

test("primary color is normalized, can be cleared, and rejects invalid hex", () => {
  assert.equal(sanitizeBrandingPatch({ primary_color: "#abc" }).patch.primary_color, "#aabbcc");
  assert.equal(sanitizeBrandingPatch({ primary_color: "" }).patch.primary_color, "");
  assert.match(sanitizeBrandingPatch({ primary_color: "biru" }).errors.join(" "), /hex/);
  const merged = mergeBranding({ primary_color: "#1d4ed8" });
  assert.equal(merged.primary_color, "#1d4ed8");
  assert.equal(toPublicBranding(merged).primary_color, "#1d4ed8");
});

test("image meta validation only accepts our R2 branding keys and image types", () => {
  const good = { key: "branding/logo-1.png", content_type: "image/png", size_bytes: 10, version: "v1", updated_at: "2026-01-01T00:00:00.000Z" };
  assert.equal(sanitizeImageMeta(good)?.key, "branding/logo-1.png");
  assert.equal(sanitizeImageMeta({ ...good, key: "evidence/x.png" }), null);
  assert.equal(sanitizeImageMeta({ ...good, content_type: "image/svg+xml" }), null);
  assert.equal(sanitizeImageMeta({ ...good, version: "" }), null);
  assert.equal(sanitizeImageMeta(null), null);
});

test("mergeBranding falls back to defaults for corrupt values", () => {
  const merged = mergeBranding({ app_name: "Baru", logo: { bogus: true }, app_background_color: "ungu" });
  assert.equal(merged.app_name, "Baru");
  assert.equal(merged.logo, null);
  assert.equal(merged.app_background_color, "");
  assert.equal(merged.company_name, DEFAULT_BRANDING.company_name);
  assert.equal(mergeBranding(undefined).app_name, "IA-DS");
});

test("public branding strips internal R2 keys", () => {
  const settings = mergeBranding({
    logo: { key: "branding/logo-1.png", content_type: "image/png", size_bytes: 5, version: "v1", updated_at: "2026-01-01T00:00:00.000Z" },
  });
  const pub = toPublicBranding(settings);
  assert.equal(pub.logo?.version, "v1");
  assert.equal(JSON.stringify(pub).includes("branding/logo-1.png"), false);
});
