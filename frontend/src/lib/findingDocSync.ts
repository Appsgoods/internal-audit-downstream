// Sinkronisasi dua arah panel draft temuan <-> dokumen TipTap (JSON murni,
// tanpa React/DOM agar dapat diuji di Node): blok temuan pada dokumen
// dipetakan per indeks ke draft panel, isian panel ditulis balik ke paragraf/
// heading/tabel Action Plan yang bersangkutan. Blok temuan baru (Tambah
// Manual) dibuat dengan format template laporan: heading Temuan Audit ->
// Faktor Penyebab -> Indikasi Risiko -> Rekomendasi -> Tanggapan Manajemen ->
// Action Plan + tabel, disisipkan sebelum tabel tanda tangan.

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
      const isSignature = /disusun\s+oleh|diketahui\s+oleh/i.test(jsonNodeText(node));
      const inAction = !isSignature && (curField === "action" || looksLikeActionPlanTable(node));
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
      if (/^action plan(?: management)?\s*:/i.test(t)) { assign("actionPara"); curField = "action"; return; }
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
  if (!m) return String(iso ?? "").trim();
  return `${Number(m[3])} ${ID_MONTHS_SHORT[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

function textParaNode(text: string): AnyJsonNode {
  return { type: "paragraph", content: text ? [{ type: "text", text }] : [] };
}

function headingNode(level: number, text: string): AnyJsonNode {
  return { type: "heading", attrs: { level }, content: text ? [{ type: "text", text }] : [] };
}

function cellNode(text: string, header = false): AnyJsonNode {
  return { type: header ? "tableHeader" : "tableCell", content: [textParaNode(text)] };
}

function rowNode(cells: string[], header = false): AnyJsonNode {
  return { type: "tableRow", content: cells.map((c) => cellNode(c, header)) };
}

function isSignatureTable(node: AnyJsonNode): boolean {
  if (node?.type !== "table") return false;
  const text = jsonNodeText(node).toLowerCase();
  return text.includes("disusun oleh") || text.includes("diketahui oleh");
}

function looksLikeActionPlanTable(node: AnyJsonNode): boolean {
  const rows: AnyJsonNode[] = Array.isArray(node?.content) ? node.content : [];
  const headerCells: string[] = Array.isArray(rows[0]?.content)
    ? rows[0].content.map((cell: AnyJsonNode) => jsonNodeText(cell).trim().toLowerCase())
    : [];
  const joined = headerCells.join(" | ");
  if (joined.includes("tindakan")) return true;
  return joined.includes("pic") && (joined.includes("target") || joined.includes("status"));
}

/** Sisipkan node sebelum tabel tanda tangan terakhir (atau di akhir dokumen). */
function insertBeforeSignature(content: AnyJsonNode[], nodes: AnyJsonNode[]): void {
  let at = content.length;
  for (let i = content.length - 1; i >= 0; i--) {
    if (isSignatureTable(content[i])) { at = i; break; }
  }
  content.splice(at, 0, ...nodes);
}

function stripLeadingNumber(text: string): { num: number | null; label: string } {
  const m = /^(\d+)\.\s*(.*)$/.exec(String(text ?? "").trim());
  if (!m) return { num: null, label: String(text ?? "").trim() };
  return { num: Number(m[1]), label: m[2].trim() };
}

/**
 * Kenali gaya penomoran template pada dokumen: template bernomor
 * ("1. Temuan Audit", "2. Faktor Penyebab", ...) vs template lama tanpa nomor
 * pada subbagian. Dokumen kosong memakai gaya bernomor seperti seed template.
 */
function detectTemplateStyle(nodes: AnyJsonNode[]): { numbered: boolean; startNumber: number; templateBlocks: number } {
  let numbered = false;
  let maxNumber = 0;
  let templateBlocks = 0;
  let seenHeading = false;
  for (const node of nodes) {
    if (node?.type !== "heading") continue;
    const { num, label } = stripLeadingNumber(jsonNodeText(node));
    const normalized = label.replace(/:+$/, "").trim().toLowerCase();
    const matched = DOC_TEMPLATE_HEADINGS.find(([re]) => re.test(normalized));
    if (!matched) continue;
    seenHeading = true;
    if (matched[1] === "temuan") templateBlocks++;
    if (num !== null) {
      maxNumber = Math.max(maxNumber, num);
      if (matched[1] !== "temuan") numbered = true;
    }
  }
  if (!seenHeading) return { numbered: true, startNumber: 1, templateBlocks: 0 };
  return { numbered, startNumber: maxNumber + 1, templateBlocks };
}

function paragraphsFor(value: string | undefined, placeholder: string): AnyJsonNode[] {
  const lines = String(value ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return lines.length ? lines.map((line) => textParaNode(line)) : [textParaNode(placeholder)];
}

/** Blok temuan baru dengan format template (heading bagian + tabel Action Plan). */
function buildTemplateBlockNodes(
  draft: FindingDraftLike,
  index: number,
  style: { numbered: boolean; startNumber: number },
): AnyJsonNode[] {
  const section = (offset: number, label: string) => {
    if (style.numbered) return `${style.startNumber + offset}. ${label}`;
    return offset === 0 ? `${index + 1}. ${label}` : label;
  };
  const title = draft.title?.trim() || "[Uraian temuan audit]";
  const kategori = draft.kategori?.trim();
  const actionPlan = draft.action_plan?.trim() || "[Tindakan]";
  const pic = draft.pic_name?.trim() || "[PIC]";
  const target = draft.target_date?.trim() ? formatTargetForDoc(draft.target_date.trim()) : "[Target selesai]";
  const nodes: AnyJsonNode[] = [
    headingNode(2, section(0, "Temuan Audit")),
    textParaNode(title),
  ];
  if (kategori) nodes.push(textParaNode(`Kategori: ${kategori}`));
  nodes.push(headingNode(2, section(1, "Faktor Penyebab")));
  nodes.push(...paragraphsFor(draft.cause, "[Faktor penyebab]"));
  nodes.push(headingNode(2, section(2, "Indikasi Risiko")));
  nodes.push(...paragraphsFor(draft.impact, "[Indikasi risiko]"));
  if (draft.risk_level?.trim()) nodes.push(textParaNode(`Risiko: ${draft.risk_level.trim()}`));
  nodes.push(headingNode(2, section(3, "Rekomendasi")));
  nodes.push(...paragraphsFor(draft.recommendation, "[Rekomendasi]"));
  nodes.push(headingNode(2, section(4, "Tanggapan Manajemen")));
  nodes.push(...paragraphsFor(draft.management_response, "[Tanggapan manajemen]"));
  nodes.push(headingNode(2, section(5, "Action Plan")));
  nodes.push({
    type: "table",
    content: [
      rowNode(["No", "Tindakan", "PIC", "Target Selesai", "Status"], true),
      rowNode(["1", actionPlan, pic, target, "[Status]"]),
    ],
  });
  return nodes;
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
  setCell(1, String(draft.action_plan ?? "").trim() || "[Tindakan]");
  setCell(2, String(draft.pic_name ?? "").trim() || "[PIC]");
  setCell(3, String(draft.target_date ?? "").trim() ? formatTargetForDoc(draft.target_date) : "[Target selesai]");
}

/** Tulis satu draft panel kembali ke dokumen TipTap (JSON), per indeks blok. */
export function applyDraftToDocJson(json: any, draft: FindingDraftLike, index: number): any {
  const clone = JSON.parse(JSON.stringify(json ?? { type: "doc", content: [] }));
  if (!Array.isArray(clone.content)) clone.content = [];
  const locate = () => parseDocBlocks(clone)[index];
  let block = locate();
  if (!block) {
    const style = detectTemplateStyle(clone.content);
    insertBeforeSignature(clone.content, buildTemplateBlockNodes(draft, index, style));
    return clone;
  }

  const setPara = (idx: number | undefined, text: string) => { if (idx !== undefined) setJsonNodeText(clone.content[idx], text); };
  const insertAfter = (afterIdx: number, text: string) => { clone.content.splice(afterIdx + 1, 0, textParaNode(text)); block = locate(); };

  if (block.mode === "template") {
    if (block.titlePara !== undefined) setPara(block.titlePara, draft.title?.trim() || "[Uraian temuan audit]");
    else if (draft.title?.trim()) { insertAfter(block.headings.temuan ?? block.start, draft.title.trim()); }
    if (!block) return clone;
    const kategoriText = draft.kategori?.trim() ? `Kategori: ${draft.kategori.trim()}` : "";
    if (block.kategoriPara !== undefined) setPara(block.kategoriPara, kategoriText);
    else if (kategoriText) { insertAfter(block.titlePara ?? block.headings.temuan ?? block.start, kategoriText); if (!block) return clone; }
    if (block.causePara !== undefined) setPara(block.causePara, draft.cause?.trim() ? draft.cause : "[Faktor penyebab]");
    else if (draft.cause?.trim()) { insertAfter(block.headings.cause ?? block.start, draft.cause); if (!block) return clone; }
    if (block.impactPara !== undefined) setPara(block.impactPara, draft.impact?.trim() ? draft.impact : "[Indikasi risiko]");
    else if (draft.impact?.trim()) { insertAfter(block.headings.impact ?? block.start, draft.impact); if (!block) return clone; }
    const riskText = draft.risk_level ? `Risiko: ${draft.risk_level}` : "";
    if (block.riskPara !== undefined) setPara(block.riskPara, riskText);
    else if (riskText) { insertAfter(block.impactPara ?? block.headings.impact ?? block.start, riskText); if (!block) return clone; }
    if (block.recommendationPara !== undefined) setPara(block.recommendationPara, draft.recommendation?.trim() ? draft.recommendation : "[Rekomendasi]");
    else if (draft.recommendation?.trim()) { insertAfter(block.headings.recommendation ?? block.start, draft.recommendation); if (!block) return clone; }
    if (block.managementPara !== undefined) setPara(block.managementPara, draft.management_response?.trim() ? draft.management_response : "[Tanggapan manajemen]");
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
