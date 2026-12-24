// Penggabungan hasil deteksi dokumen ke state panel draft temuan (fungsi murni
// agar mudah diuji). Pencocokan utama memakai finding_key, lalu posisi blok
// (indeks) sebagai cadangan: draft manual yang key-nya acak tetap menyerap
// hasil deteksi bloknya sendiri dan tidak terduplikasi saat auto-deteksi.

export type FindingDraftMergeLike = {
  finding_key: string;
  title: string;
  kategori?: string;
  cause: string;
  impact: string;
  risk_level: string;
  recommendation: string;
  management_response: string;
  action_plan: string;
  pic_name: string;
  target_date: string;
  pic_user_id?: string;
  sort_order?: number;
  already_exists?: boolean;
};

const MERGE_TEXT_FIELDS = [
  "title", "kategori", "cause", "impact", "risk_level", "recommendation",
  "management_response", "action_plan", "pic_name", "target_date",
] as const;

export function hasDraftContent(draft: Partial<FindingDraftMergeLike>): boolean {
  return MERGE_TEXT_FIELDS.some((field) => String(draft[field] ?? "").trim() !== "");
}

export function mergeDetectedDrafts<T extends FindingDraftMergeLike>(
  prev: T[],
  detected: FindingDraftMergeLike[],
  resolvePicId: (name?: string) => string,
): { drafts: T[]; additions: number } {
  const used = new Set<number>();
  const keyIndex = new Map<string, number>();
  detected.forEach((draft, index) => {
    if (draft.finding_key && !keyIndex.has(draft.finding_key)) keyIndex.set(draft.finding_key, index);
  });

  const merged = prev.map((draft, index) => {
    let detectedIndex = keyIndex.get(draft.finding_key);
    if (detectedIndex !== undefined && used.has(detectedIndex)) detectedIndex = undefined;
    if (detectedIndex === undefined && index < detected.length && !used.has(index)) detectedIndex = index;
    if (detectedIndex === undefined) return { ...draft, sort_order: index };
    used.add(detectedIndex);
    const det = detected[detectedIndex];
    const next = { ...draft, sort_order: index } as T;
    for (const field of MERGE_TEXT_FIELDS) {
      const incoming = String(det[field] ?? "").trim();
      if (incoming) (next as Record<string, unknown>)[field] = det[field];
    }
    if (String(det.pic_name ?? "").trim()) {
      const resolved = resolvePicId(det.pic_name);
      if (resolved) next.pic_user_id = resolved;
    }
    return next;
  });

  const existingKeys = new Set(merged.map((draft) => draft.finding_key));
  const additionsList: T[] = [];
  detected.forEach((det, index) => {
    if (used.has(index)) return;
    if (!hasDraftContent(det)) return;
    used.add(index);
    let key = det.finding_key || `fk-${index + 1}`;
    if (existingKeys.has(key)) key = `fk-doc-${index + 1}-${Date.now().toString(36)}`;
    existingKeys.add(key);
    additionsList.push({
      ...(det as unknown as T),
      finding_key: key,
      title: det.title ?? "",
      kategori: det.kategori ?? "",
      cause: det.cause ?? "",
      impact: det.impact ?? "",
      risk_level: det.risk_level ?? "",
      recommendation: det.recommendation ?? "",
      management_response: det.management_response ?? "",
      action_plan: det.action_plan ?? "",
      pic_name: det.pic_name ?? "",
      target_date: det.target_date ?? "",
      pic_user_id: det.pic_user_id || resolvePicId(det.pic_name) || "",
      sort_order: merged.length + additionsList.length,
    });
  });

  return { drafts: [...merged, ...additionsList], additions: additionsList.length };
}
