// Sinkronisasi dua arah panel draft temuan <-> dokumen TipTap (JSON murni,
// tanpa React/DOM agar dapat diuji di Node): blok temuan pada dokumen
// dipetakan per indeks ke draft panel, isian panel ditulis balik ke paragraf/
// heading/tabel Action Plan yang bersangkutan.

export interface FindingDraftLike {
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
}

type AnyJsonNode = Record<string, any>;

function jsonNodeText(node: AnyJsonNode): string {
  if (!node) return "";
  if (node.type === "text") return String(node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  const inner = Array.isArray(node.content) ? node.content.map(jsonNodeText).join("") : "";
  return node.type === "paragraph" || node.type === "heading" ? inner + "\n" : inner;
}

function setJsonNodeText(node: AnyJsonNode, value: string): void {
  node.content = value ? [{ type: "text", text: value }] : [];
}

const DOC_TEMPLATE_HEADINGS: Array<[RegExp, string]> = [
  [/^temuan audit$/, "temuan"],
  [/^temuan\s*\d*$/, "temuan"],
  [/^faktor penyebab$/, "cause"],
  [/^indikasi risiko$/, "impact"],
  [/^rekomendasi(?: internal audit)?$/, "recommendation"],
  [/^tanggapan manajemen$/, "management"],
  [/^action plan(?: management)?$/, "action"],
  [/^kategori$/, "kategori"],
  [/^risiko$/, "risk"],
];

type DocBlock = {
  start: number;
  end: number;
  mode: "template" | "legacy";
  titleHeading?: number;
  titlePara?: number;
  kategoriPara?: number;
  causePara?: number;
  impactPara?: number;
  riskPara?: number;
  recommendationPara?: number;
  managementPara?: number;
  actionPara?: number;
  actionTable?: number;
  picPara?: number;
  headings: Record<string, number>;
  lastFieldIndex: number;
  hasField: boolean;
};

function parseDocBlocks(json: any): DocBlock[] {
  const nodes: AnyJsonNode[] = Array.isArray(json?.content) ? json.content : [];
  const blocks: DocBlock[] = [];
  let cur: DocBlock | null = null;
  let curField: string | null = null;
  nodes.forEach((node, i) => {
    if (node?.type === "heading") {
      const label = jsonNodeText(node).trim().replace(/^\d+\.\s*/, "").replace(/:+$/, "").trim().toLowerCase();
      const matched = DOC_TEMPLATE_HEADINGS.find(([re]) => re.test(label));
      if (matched?.[1] === "temuan") {
        cur = { start: i, end: i + 1, mode: "template", titleHeading: i, headings: { temuan: i }, lastFieldIndex: i, hasField: false };
        blocks.push(cur);
        curField = "temuan";
      } else if (matched && cur?.mode === "template") {
        cur.headings[matched[1]] = i;
        cur.lastFieldIndex = Math.max(cur.lastFieldIndex, i);
        cur.hasField = true;
        curField = matched[1];
      } else {
        cur = { start: i, end: i + 1, mode: "legacy", titleHeading: i, headings: {}, lastFieldIndex: i, hasField: false };
        blocks.push(cur);
        curField = null;
      }
      return;
    }
    if (!cur) return;
    const assign = (key: "titlePara" | "kategoriPara" | "causePara" | "impactPara" | "riskPara" | "recommendationPara" | "managementPara" | "actionPara" | "actionTable" | "picPara") => {
      cur![key] = i;
      cur!.lastFieldIndex = Math.max(cur!.lastFieldIndex, i);
      if (key !== "titlePara") cur!.hasField = true;
    };
    if (node?.type === "table") {
      const inAction = cur.mode === "template" ? curField === "action" : true;
      if (inAction && cur.actionTable === undefined) assign("actionTable");
      return;
    }
    if (node?.type !== "paragraph") return;
    const t = jsonNodeText(node).trim();
    if (/^kategori\s*:/i.test(t)) { assign("kategoriPara"); return; }
    if (/^risiko\s*:/i.test(t)) { assign("riskPara"); return; }
    if (/^pic\s*:/i.test(t)) { assign("picPara"); return; }
    if (cur.mode === "legacy") {
      if (/^faktor penyebab\s*:/i.test(t)) { assign("causePara"); return; }
      if (/^indikasi risiko\s*:/i.test(t)) { assign("impactPara"); return; }
      if (/^rekomendasi(?: internal audit)?\s*:/i.test(t)) { assign("recommendationPara"); return; }
      if (/^tanggapan manajemen\s*:/i.test(t)) { assign("managementPara"); return; }
      if (/^action plan(?: management)?\s*:/i.test(t)) { assign("actionPara"); return; }
      if (cur.titlePara === undefined) assign("titlePara");
      return;
    }
    if (curField === "temuan") { if (cur.titlePara === undefined) assign("titlePara"); }
    else if (curField === "cause") assign("causePara");
    else if (curField === "impact") assign("impactPara");
    else if (curField === "recommendation") assign("recommendationPara");
    else if (curField === "management") assign("managementPara");
    else if (curField === "action") assign("actionPara");
    else if (curField === "kategori") assign("kategoriPara");
    else if (curField === "risk") assign("riskPara");
  });
  for (const b of blocks) b.end = b.lastFieldIndex + 1;
  // Hanya blok dengan field temuan yang dihitung (judul laporan, ringkasan
  // eksekutif, dan pembuka lain bukan draft) — sama dengan gerbang deteksi backend.
  return blocks.filter((b) => b.hasField);
}

const ID_MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
function formatTargetForDoc(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? "").trim());
  if (!m) return String(iso ?? "");
  return `${Number(m[3])} ${ID_MONTHS_SHORT[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

function setActionTableCells(tableNode: AnyJsonNode, draft: FindingDraftLike): void {
  if (!Array.isArray(tableNode.content) || !tableNode.content.length) return;
  while (tableNode.content.length < 2) {
    const tpl = JSON.parse(JSON.stringify(tableNode.content[0]));
    for (const cell of tpl.content ?? []) {
      if (Array.isArray(cell.content) && cell.content[0]) cell.content[0].content = [];
    }
    tableNode.content.push(tpl);
  }
  const row = tableNode.content[1];
  const setCell = (ci: number, value: string) => {
    const cell = row?.content?.[ci];
    if (!cell) return;
    if (!Array.isArray(cell.content) || !cell.content.length) cell.content = [{ type: "paragraph", content: [] }];
    cell.content[0].content = value ? [{ type: "text", text: value }] : [];
  };
  setCell(1, draft.action_plan ?? "");
  setCell(2, draft.pic_name ?? "");
  setCell(3, formatTargetForDoc(draft.target_date ?? ""));
}

function textParaNode(text: string): AnyJsonNode {
  return { type: "paragraph", content: text ? [{ type: "text", text }] : [] };
}

/** Tulis satu draft panel kembali ke dokumen TipTap (JSON), per indeks blok. */
export function applyDraftToDocJson(json: any, draft: FindingDraftLike, index: number): any {
  const clone = JSON.parse(JSON.stringify(json ?? { type: "doc", content: [] }));
  if (!Array.isArray(clone.content)) clone.content = [];
  const locate = () => parseDocBlocks(clone)[index];
  let block = locate();
  if (!block) {
    const nodes: AnyJsonNode[] = [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: draft.title || `Temuan ${index + 1}` }] },
    ];
    if (draft.kategori?.trim()) nodes.push(textParaNode(`Kategori: ${draft.kategori.trim()}`));
    if (draft.cause?.trim()) nodes.push(textParaNode(`Faktor Penyebab: ${draft.cause.trim()}`));
    if (draft.impact?.trim()) nodes.push(textParaNode(`Indikasi Risiko: ${draft.impact.trim()}`));
    if (draft.risk_level) nodes.push(textParaNode(`Risiko: ${draft.risk_level}`));
    if (draft.recommendation?.trim()) nodes.push(textParaNode(`Rekomendasi: ${draft.recommendation.trim()}`));
    if (draft.management_response?.trim()) nodes.push(textParaNode(`Tanggapan Manajemen: ${draft.management_response.trim()}`));
    if (draft.action_plan?.trim()) nodes.push(textParaNode(`Action Plan: ${draft.action_plan.trim()}`));
    if (draft.pic_name?.trim() || draft.target_date) {
      nodes.push(textParaNode(`PIC: ${draft.pic_name?.trim() || "-"} | Target Selesai: ${draft.target_date || "-"}`));
    }
    clone.content.push(...nodes);
    return clone;
  }

  const setPara = (idx: number | undefined, text: string) => { if (idx !== undefined) setJsonNodeText(clone.content[idx], text); };
  const insertAfter = (afterIdx: number, text: string) => { clone.content.splice(afterIdx + 1, 0, textParaNode(text)); block = locate(); };

  if (block.mode === "template") {
    if (block.titlePara !== undefined) setPara(block.titlePara, draft.title ?? "");
    else if (draft.title?.trim()) { insertAfter(block.headings.temuan ?? block.start, draft.title); }
    if (!block) return clone;
    const kategoriText = draft.kategori?.trim() ? `Kategori: ${draft.kategori.trim()}` : null;
    if (block.kategoriPara !== undefined) { if (kategoriText) setPara(block.kategoriPara, kategoriText); }
    else if (kategoriText) { insertAfter(block.titlePara ?? block.headings.temuan ?? block.start, kategoriText); if (!block) return clone; }
    if (block.causePara !== undefined) setPara(block.causePara, draft.cause ?? "");
    else if (draft.cause?.trim()) { insertAfter(block.headings.cause ?? block.start, draft.cause); if (!block) return clone; }
    if (block.impactPara !== undefined) setPara(block.impactPara, draft.impact ?? "");
    else if (draft.impact?.trim()) { insertAfter(block.headings.impact ?? block.start, draft.impact); if (!block) return clone; }
    const riskText = draft.risk_level ? `Risiko: ${draft.risk_level}` : null;
    if (block.riskPara !== undefined) setPara(block.riskPara, riskText ?? "Risiko:");
    else if (riskText) { insertAfter(block.impactPara ?? block.headings.impact ?? block.start, riskText); if (!block) return clone; }
    if (block.recommendationPara !== undefined) setPara(block.recommendationPara, draft.recommendation ?? "");
    else if (draft.recommendation?.trim()) { insertAfter(block.headings.recommendation ?? block.start, draft.recommendation); if (!block) return clone; }
    if (block.managementPara !== undefined) setPara(block.managementPara, draft.management_response ?? "");
    else if (draft.management_response?.trim()) { insertAfter(block.headings.management ?? block.start, draft.management_response); if (!block) return clone; }
    if (block.actionTable !== undefined) setActionTableCells(clone.content[block.actionTable], draft);
    else if (block.actionPara !== undefined) setPara(block.actionPara, draft.action_plan ?? "");
    else if (draft.action_plan?.trim()) insertAfter(block.headings.action ?? block.start, draft.action_plan);
  } else {
    if (block.titleHeading !== undefined) setJsonNodeText(clone.content[block.titleHeading], draft.title?.trim() || `Temuan ${index + 1}`);
    const labelled = (
      paraIdx: number | undefined,
      label: string,
      value: string | undefined,
      afterIdx: number | undefined,
    ) => {
      const v = String(value ?? "");
      if (paraIdx !== undefined) setPara(paraIdx, `${label}: ${v}`);
      else if (v.trim()) insertAfter(afterIdx ?? block!.start, `${label}: ${v}`);
    };
    labelled(block.kategoriPara, "Kategori", draft.kategori, block.titleHeading);
    if (!block) return clone;
    labelled(block.causePara, "Faktor Penyebab", draft.cause, block.kategoriPara ?? block.titleHeading);
    if (!block) return clone;
    labelled(block.impactPara, "Indikasi Risiko", draft.impact, block.causePara ?? block.titleHeading);
    if (!block) return clone;
    labelled(block.riskPara, "Risiko", draft.risk_level, block.impactPara ?? block.titleHeading);
    if (!block) return clone;
    labelled(block.recommendationPara, "Rekomendasi", draft.recommendation, block.riskPara ?? block.impactPara ?? block.titleHeading);
    if (!block) return clone;
    labelled(block.managementPara, "Tanggapan Manajemen", draft.management_response, block.recommendationPara ?? block.titleHeading);
    if (!block) return clone;
    if (block.actionTable !== undefined) setActionTableCells(clone.content[block.actionTable], draft);
    else labelled(block.actionPara, "Action Plan", draft.action_plan, block.managementPara ?? block.titleHeading);
    if (!block) return clone;
    if (draft.pic_name?.trim() || draft.target_date) {
      const picText = `PIC: ${draft.pic_name?.trim() || "-"} | Target Selesai: ${draft.target_date || "-"}`;
      if (block.picPara !== undefined) setPara(block.picPara, picText);
      else insertAfter(block.actionPara ?? block.actionTable ?? block.managementPara ?? block.start, picText);
    }
  }
  return clone;
}

export function removeBlockFromDocJson(json: any, index: number): any {
  const clone = JSON.parse(JSON.stringify(json ?? { type: "doc", content: [] }));
  if (!Array.isArray(clone.content)) return clone;
  const block = parseDocBlocks(clone)[index];
  if (!block) return clone;
  clone.content.splice(block.start, Math.max(0, block.end - block.start));
  return clone;
}

