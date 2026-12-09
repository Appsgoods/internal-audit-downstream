import test from "node:test";
import assert from "node:assert/strict";
import { getSafeUploadExtension, sanitizeFileName, validateUpload, validateUploadFileName } from "./validation.ts";

test("validateUpload rejects unsupported mime and oversize", () => {
  assert.match(validateUpload("text/plain", 10) || "", /Hanya file/);
  assert.match(validateUpload("application/pdf", 10 * 1024 * 1024 + 1) || "", /10MB/);
  assert.equal(validateUpload("application/pdf", 1024), null);
});

test("validateUploadFileName blocks mismatch and traversal", () => {
  assert.match(validateUploadFileName("../evil.pdf", "application/pdf") || "", /tidak valid/);
  assert.match(validateUploadFileName("note.pdf.exe", "application/pdf") || "", /tidak sesuai|Ekstensi/);
  assert.equal(validateUploadFileName("evidence.PDF", "application/pdf"), null);
});

test("sanitize and extension mapping are safe", () => {
  assert.equal(getSafeUploadExtension("application/pdf", "x.txt"), "pdf");
  assert.equal(sanitizeFileName('bad"name\n.pdf'), "bad_name_.pdf");
});
