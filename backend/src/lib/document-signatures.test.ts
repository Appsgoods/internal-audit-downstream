import test from "node:test";
import assert from "node:assert/strict";
import {
  SIGNATURE_HIERARCHY,
  isSignatureEntityType,
  isSignatureMethod,
  isSignatureSlot,
  signerKeyFor,
  signatureStatement,
  slotForOrder,
  slotRank,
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

test("slotRank dan slotForOrder mengikuti hierarki per entitas", () => {
  assert.equal(slotRank("laporan", "prepared"), 1);
  assert.equal(slotRank("laporan", "approved"), 3);
  assert.equal(slotRank("laporan", "received"), 4);
  assert.equal(slotRank("penugasan", "issued"), 1);
  assert.equal(slotRank("penugasan", "acknowledged"), 3);
  assert.equal(slotRank("action_plan", "committed"), 1);
  assert.equal(slotForOrder("laporan", 2), "reviewed");
  assert.equal(slotForOrder("laporan", 5), "received");
  assert.equal(slotForOrder("verifikasi", 2), "verified");
  assert.equal(isSignatureSlot("prepared"), true);
  assert.equal(isSignatureSlot("cover"), false);
});

test("signerKeyFor membedakan internal dan eksternal", () => {
  assert.equal(signerKeyFor("Nama", "user-1", "digital"), "u:user-1");
  assert.equal(signerKeyFor("Manajemen", null, "otp_email"), "e:manajemen:otp_email");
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
  assert.equal(binds[5], "prepared", "slot turunan order 1 finding");
  assert.ok(String(binds[6]).startsWith("e:"), "signer_key eksternal");
  assert.equal(String(binds[8]).length, 200);
  assert.equal(binds[16], "signed");
  assert.ok(typeof binds[17] === "string" && binds[17]);
  assert.equal(binds[18], "catatan approval");
});
