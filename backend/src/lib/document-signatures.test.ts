import test from "node:test";
import assert from "node:assert/strict";
import {
  SIGNATURE_HIERARCHY,
  isSignatureEntityType,
  isSignatureMethod,
  signatureStatement,
} from "./document-signatures.ts";

function fakeDb() {
  const calls: Array<{ sql: string; binds: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...binds: unknown[]) {
          calls.push({ sql, binds });
          return { sql, binds };
        },
      };
    },
  } as unknown as D1Database;
  return { db, calls };
}

test("validasi jenis entitas dan metode TTD", () => {
  assert.equal(isSignatureEntityType("finding"), true);
  assert.equal(isSignatureEntityType("berita_acara"), true);
  assert.equal(isSignatureEntityType("lainnya"), false);
  assert.equal(isSignatureMethod("digital"), true);
  assert.equal(isSignatureMethod("upload_basah"), true);
  assert.equal(isSignatureMethod("otp_email"), true);
  assert.equal(isSignatureMethod("palsu"), false);
});

test("setiap dokumen utama punya hierarki TTD berurutan", () => {
  for (const type of [
    "perencanaan", "penugasan", "kertas_kerja", "finding", "action_plan",
    "verifikasi", "penutupan", "laporan", "berita_acara", "executive_summary", "format_laporan",
  ] as const) {
    const hierarchy = SIGNATURE_HIERARCHY[type];
    assert.ok(hierarchy && hierarchy.length > 0, `${type} belum punya hierarki`);
    assert.ok(hierarchy.every((step) => step.step && step.role));
  }
});

test("signatureStatement membatasi teks, menandai status, dan mengisi signed_at", () => {
  const { db, calls } = fakeDb();
  signatureStatement(db, {
    entityType: "finding",
    entityId: "finding-1",
    signerName: "N".repeat(300),
    signerRole: "Manager",
    status: "signed",
    note: "catatan approval",
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /INSERT INTO document_signatures/);
  const binds = calls[0].binds;
  assert.equal(binds[1], "finding");
  assert.equal(binds[2], "finding-1");
  assert.equal(binds[4], 1, "sign_order default 1");
  assert.equal(String(binds[6]).length, 200);
  assert.equal(binds[13], "signed");
  assert.ok(typeof binds[14] === "string" && binds[14]);
  assert.equal(binds[15], "catatan approval");
});
