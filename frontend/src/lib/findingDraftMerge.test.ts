import test from "node:test";
import assert from "node:assert/strict";
import { hasDraftContent, mergeDetectedDrafts, type FindingDraftMergeLike } from "./findingDraftMerge.ts";

const baseDraft = (over: Partial<FindingDraftMergeLike> = {}): FindingDraftMergeLike => ({
  finding_key: "fk-1",
  title: "Temuan",
  kategori: "",
  cause: "",
  impact: "",
  risk_level: "",
  recommendation: "",
  management_response: "",
  action_plan: "",
  pic_name: "",
  target_date: "",
  pic_user_id: "",
  sort_order: 0,
  ...over,
});

const resolvePic = (name?: string) => (String(name ?? "").trim().toLowerCase() === "budi" ? "pic-budi" : "");

test("mergeDetectedDrafts mencocokkan draft manual lewat posisi tanpa duplikasi", () => {
  const prev = [
    baseDraft({ finding_key: "fk-manual-abc", title: "Temuan manual baru", sort_order: 0 }),
  ];
  const detected = [
    baseDraft({ finding_key: "fk-1", title: "Temuan manual baru", cause: "Sebab dari editor", pic_name: "Budi" }),
  ];
  const res = mergeDetectedDrafts(prev, detected, resolvePic);
  assert.equal(res.additions, 0);
  assert.equal(res.drafts.length, 1);
  assert.equal(res.drafts[0].finding_key, "fk-manual-abc");
  assert.equal(res.drafts[0].cause, "Sebab dari editor");
  assert.equal(res.drafts[0].pic_user_id, "pic-budi");
});

test("mergeDetectedDrafts menambahkan blok baru di dokumen dan melewati placeholder kosong", () => {
  const prev = [baseDraft({ finding_key: "fk-manual-abc", title: "Satu" })];
  const detected = [
    baseDraft({ finding_key: "fk-1", title: "Satu" }),
    baseDraft({ finding_key: "fk-2", title: "Dua", action_plan: "Rencana" }),
  ];
  const res = mergeDetectedDrafts(prev, detected, resolvePic);
  assert.equal(res.additions, 1);
  assert.equal(res.drafts.length, 2);
  assert.equal(res.drafts[1].finding_key, "fk-2");
  assert.equal(res.drafts[1].action_plan, "Rencana");

  const emptyRes = mergeDetectedDrafts([], [baseDraft({ finding_key: "fk-1", title: "" })], resolvePic);
  assert.equal(emptyRes.additions, 0);
  assert.equal(emptyRes.drafts.length, 0);
});

test("mergeDetectedDrafts mempertahankan field panel bila dokumen kosong dan memperbarui bila terisi", () => {
  const prev = [baseDraft({ finding_key: "fk-1", title: "Judul panel", cause: "Sebab panel", risk_level: "Tinggi" })];
  const detected = [baseDraft({ finding_key: "fk-2", title: "Judul dokumen", cause: "" })];
  const res = mergeDetectedDrafts(prev, detected, resolvePic);
  assert.equal(res.drafts[0].title, "Judul dokumen");
  assert.equal(res.drafts[0].cause, "Sebab panel");
  assert.equal(res.drafts[0].risk_level, "Tinggi");
  // Key panel dipertahankan agar PUT finding-drafts memperbarui baris yang sama.
  assert.equal(res.drafts[0].finding_key, "fk-1");
});

test("hasDraftContent mengabaikan draft yang seluruh field kosong", () => {
  assert.equal(hasDraftContent(baseDraft({ title: "" })), false);
  assert.equal(hasDraftContent(baseDraft({ title: "", pic_name: "Budi" })), true);
});
