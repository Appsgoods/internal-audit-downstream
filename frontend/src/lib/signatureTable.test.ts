import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSignatureTableNode,
  isSignatureTableNode,
  syncSignatureTableDoc,
  signatureTableFingerprint,
  type SignatureTableSignature,
} from "./signatureTable.ts";

const text = (value: string) => ({ type: "text", text: value });
const para = (value: string) => ({ type: "paragraph", content: value ? [text(value)] : [] });
const cell = (value: string) => ({ type: "tableCell", content: [para(value)] });
const row = (cells: string[]) => ({ type: "tableRow", content: cells.map(cell) });

const staticSignatureTable = {
  type: "table",
  content: [
    row(["Disusun oleh", "Diketahui oleh"]),
    row(["[Nama Auditor]", "[Nama Penyetuju]"]),
  ],
};

const docWithStaticTable = {
  type: "doc",
  content: [
    { type: "paragraph", content: [text("1. Temuan Audit")] },
    staticSignatureTable,
  ],
};

const signedRow: SignatureTableSignature = {
  slot: "prepared",
  sign_order: 1,
  signer_name: "Budi Santoso",
  signer_role: "staff_auditor",
  status: "signed",
  signed_at: "2026-12-24T10:00:00.000Z",
  signature_method: "digital",
};

test("isSignatureTableNode mengenali tabel tanda tangan statis dan menolak tabel lain", () => {
  assert.equal(isSignatureTableNode(staticSignatureTable), true);
  assert.equal(isSignatureTableNode(row(["No", "Tindakan"])), false);
});

test("buildSignatureTableNode membuat sel dinamis dari data signature", () => {
  const node = buildSignatureTableNode([signedRow], []);
  const body = JSON.stringify(node);
  assert.match(body, /Budi Santoso/);
  assert.match(body, /Ditandatangani/);
  assert.doesNotMatch(body, /\[Nama Auditor\]/);
  // Minimal slot tetap tampil sebagai sel kosong.
  assert.match(body, /Belum ada penandatangan/);
});

test("buildSignatureTableNode tanpa signature tetap menampilkan slot konfigurasi kosong", () => {
  const node = buildSignatureTableNode([], []);
  const body = JSON.stringify(node);
  assert.match(body, /Disusun oleh/);
  assert.match(body, /Belum ditandatangani/);
  assert.match(body, /Belum ada penandatangan/);
});

test("syncSignatureTableDoc mengganti placeholder statis dengan tabel dinamis", () => {
  const next = syncSignatureTableDoc(docWithStaticTable, [signedRow], []);
  assert.notEqual(next, docWithStaticTable);
  const body = JSON.stringify(next);
  assert.match(body, /Budi Santoso/);
  assert.doesNotMatch(body, /\[Nama Auditor\]/);
  // Idempotent: dokumen yang sudah sinkron dikembalikan apa adanya.
  assert.equal(syncSignatureTableDoc(next, [signedRow], []), next);
});

test("syncSignatureTableDoc menyisipkan tabel tanda tangan bila dokumen belum punya", () => {
  const doc = { type: "doc", content: [{ type: "paragraph", content: [text("Halo")] }] };
  const next = syncSignatureTableDoc(doc, [signedRow], []) as { type: string; content: unknown[] };
  assert.equal(next.type, "doc");
  assert.equal(next.content.length, 2);
  assert.equal(isSignatureTableNode(next.content[1]), true);
  assert.ok(signatureTableFingerprint(staticSignatureTable).length > 0);
});
