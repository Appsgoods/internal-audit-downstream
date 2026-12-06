import assert from "node:assert/strict";
import test from "node:test";
import { app } from "../src/index";
import { hasValidUploadSignature, isValidDate, validateUpload } from "../src/lib/validation";

const env = {
  DB: {} as D1Database,
  EVIDENCE_BUCKET: {} as R2Bucket,
  JWT_SECRET: "test-only-secret",
};

test("public registration requires valid details", async () => {
  const response = await app.request(
    "/api/auth/register",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) },
    env
  );
  assert.equal(response.status, 400);
});

test("health endpoint checks D1 readiness", async () => {
  const healthEnv = {
    ...env,
    DB: {
      prepare(sql: string) {
        assert.equal(sql, "SELECT 1 AS ready");
        return { async first() { return { ready: 1 }; } };
      },
    } as unknown as D1Database,
  };
  const response = await app.request("/health", undefined, healthEnv);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", app: "IA-DS" });
});

test("admin API rejects anonymous requests before accessing D1", async () => {
  const response = await app.request("/api/admin/users", {}, env);
  assert.equal(response.status, 401);
});

test("Action Plan and monthly-cutoff collection routes require authentication", async () => {
  const actionPlans = await app.request("/api/action-plans", { method: "POST" }, env);
  const cutoffs = await app.request("/api/monthly-cutoffs", {}, env);
  assert.equal(actionPlans.status, 401);
  assert.equal(cutoffs.status, 401);
});

test("evidence validation accepts only bounded PDF, JPEG, and PNG uploads", () => {
  assert.equal(validateUpload("application/pdf", 1024), null);
  assert.equal(validateUpload("image/jpeg", 1024), null);
  assert.equal(validateUpload("image/png", 1024), null);
  assert.notEqual(validateUpload("image/webp", 1024), null);
  assert.notEqual(validateUpload("application/pdf", 10 * 1024 * 1024 + 1), null);
  assert.notEqual(validateUpload("image/png", 0), null);
});

test("evidence signatures must match the declared content type", () => {
  assert.equal(hasValidUploadSignature("application/pdf", new TextEncoder().encode("%PDF-1.7")), true);
  assert.equal(hasValidUploadSignature("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff])), true);
  assert.equal(hasValidUploadSignature("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  assert.equal(hasValidUploadSignature("image/png", new TextEncoder().encode("%PDF-1.7")), false);
});

test("date validation rejects normalized and non-leap calendar dates", () => {
  assert.equal(isValidDate("2024-02-29"), true);
  assert.equal(isValidDate("2025-02-29"), false);
  assert.equal(isValidDate("2025-02-31"), false);
  assert.equal(isValidDate("2025-2-03"), false);
});
