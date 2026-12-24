// Deteksi temuan dari TipTap JSON (dipisah agar mudah diuji tanpa route/D1).
//
// Dua struktur dokumen didukung dan dipetakan ke draft yang sama:
// 1. Template terbaru: heading per bagian berurutan (Temuan Audit ->
//    Faktor Penyebab -> Indikasi Risiko -> Risiko -> Rekomendasi ->
//    Tanggapan Manajemen -> Action Plan), nilai pada paragraf/tabel Action Plan.
// 2. Struktur lama: satu heading judul temuan diikuti paragraf berlabel
//    ("Faktor Penyebab: ...", "Indikasi Risiko: ...", "Kategori: ...", dst.).
// Placeholder template ("[Uraian temuan]") diperlakukan sebagai kosong.

export function tiptapText(node: any): string {
  if (!node) return "";
  if (node.type === "text") return String(node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  const inner = Array.isArray(node.content) ? node.content.map(tiptapText).join("") : "";
  return node.type === "paragraph" || node.type === "heading" ? inner + "\n" : inner;
}

const MONTHS_ID: Record<string, number> = {
  januari: 1, jan: 1, februari: 2, feb: 2, maret: 3, mar: 3, april: 4, apr: 4,
  mei: 5, juni: 6, jun: 6, juli: 7, jul: 7, agustus: 8, agu: 8, ags: 8,
  september: 9, sep: 9, sept: 9, oktober: 10, okt: 10, november: 11, nov: 11,
  desember: 12, des: 12,
};

/** Normalisasi tanggal target ke ISO yyyy-mm-dd bila dikenali (13 Jun 2025, 13/06/2025). */
export function parseTargetDate(raw: string): string {
  const t = String(raw ?? "").trim();
  if (!t) return "";
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(t);
  if (m) {
    const month = MONTHS_ID[m[2].toLowerCase()];
    if (month) return `${m[3]}-${String(month).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return t.slice(0, 20);
}

function cleanField(text: string): string {
  const t = String(text ?? "").trim();
  return /^\[.*\]$/.test(t) ? "" : t;
}

function stripNumbering(title: string): string {
  return title.replace(/^\d+\.\s*/, "").trim();
}

const TEMPLATE_HEADINGS: Array<[RegExp, string]> = [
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

const FIELD_BY_HEADING: Record<string, string> = {
  cause: "cause",
  impact: "impact",
  recommendation: "recommendation",
  management: "management_response",
  action: "action_plan",
  kategori: "kategori",
  risk: "risk",
};

type Block = {
  mode: "template" | "legacy";
  findingKey?: string;
  headingTitle: string;
  titleParaText: string;
  fields: Record<string, string>;
  hasField: boolean;
  actionTableSeen: boolean;
};

function isSignatureTable(node: any): boolean {
  const text = tiptapText(node).toLowerCase();
  return text.includes("disusun oleh") || text.includes("diketahui oleh");
}

function looksLikeActionPlanTable(node: any): boolean {
  const rows: any[] = Array.isArray(node?.content) ? node.content : [];
  const headerCells: string[] = Array.isArray(rows[0]?.content)
    ? rows[0].content.map((cell: any) => tiptapText(cell).trim().toLowerCase())
    : [];
  const joined = headerCells.join(" | ");
  if (joined.includes("tindakan")) return true;
  return joined.includes("pic") && (joined.includes("target") || joined.includes("status"));
}

function parseActionTable(node: any, fields: Record<string, string>): void {
  const rows: any[] = Array.isArray(node?.content) ? node.content : [];
  const dataRow = rows[1] ?? rows[0];
  const cells: string[] = Array.isArray(dataRow?.content) ? dataRow.content.map((c: any) => tiptapText(c).trim()) : [];
  if (cells[1] && !fields.action_plan) fields.action_plan = cleanField(cells[1]);
  if (cells[2] && !fields.pic_name) fields.pic_name = cleanField(cells[2]);
  if (cells[3] && !fields.target_date) fields.target_date = parseTargetDate(cleanField(cells[3]));
}

function appendField(fields: Record<string, string>, key: string, value: string): void {
  const v = cleanField(value);
  if (!v) return;
  fields[key] = fields[key] ? `${fields[key]}\n${v}` : v;
}

/** Deteksi temuan dari TipTap JSON: struktur template terbaru maupun struktur label lama. */
export function detectFindingDrafts(contentJson: any): Array<Record<string, unknown>> {
  const nodes: any[] = Array.isArray(contentJson?.content) ? contentJson.content : [];
  const blocks: Block[] = [];
  let current: Block | null = null;
  let currentField: string | null = null;

  const startBlock = (mode: Block["mode"], node: any): Block => {
    const b: Block = {
      mode,
      findingKey: node?.attrs?.findingKey ? String(node.attrs.findingKey) : undefined,
      headingTitle: stripNumbering(tiptapText(node).trim()),
      titleParaText: "",
      fields: {},
      hasField: false,
      actionTableSeen: false,
    };
    blocks.push(b);
    return b;
  };

  for (const node of nodes) {
    if (!node || typeof node !== "object") continue;
    if (node.type === "heading") {
      const label = stripNumbering(tiptapText(node).trim()).replace(/:+$/, "").trim().toLowerCase();
      const matched = TEMPLATE_HEADINGS.find(([re]) => re.test(label));
      if (matched?.[1] === "temuan") {
        current = startBlock("template", node);
        currentField = "temuan";
      } else if (matched && current?.mode === "template") {
        currentField = matched[1];
        if (FIELD_BY_HEADING[matched[1]]) current.hasField = true;
      } else {
        current = startBlock("legacy", node);
        currentField = null;
      }
      continue;
    }
    if (!current) continue;

    if (node.type === "table") {
      // Tabel info laporan / tabel tanda tangan bukan Action Plan; tabel
      // Action Plan hanya dibaca setelah bagian Action Plan atau bila
      // header tabel memang berisi kolom Tindakan/PIC.
      const inAction = !isSignatureTable(node) && (currentField === "action" || looksLikeActionPlanTable(node));
      if (inAction && !current.actionTableSeen) {
        const before = { ...current.fields };
        parseActionTable(node, current.fields);
        if (current.fields.action_plan || current.fields.pic_name || current.fields.target_date) {
          if (current.fields.action_plan !== before.action_plan || current.fields.pic_name !== before.pic_name) current.hasField = true;
        }
        current.actionTableSeen = true;
      }
      continue;
    }
    if (node.type !== "paragraph") continue;
    const paraText = tiptapText(node).trim();
    if (!paraText) continue;

    // Paragraf berlabel (struktur lama, atau baris tambahan pada template).
    const picMatch = /^pic\s*:\s*([^|]+?)\s*(?:\|\s*target(?: selesai)?\s*:\s*(.+))?$/i.exec(paraText);
    if (picMatch) {
      current.fields.pic_name = cleanField(picMatch[1]);
      if (picMatch[2]) current.fields.target_date = parseTargetDate(picMatch[2]);
      current.hasField = true;
      continue;
    }
    const labelled: Array<[RegExp, string]> = [
      [/^kategori\s*:\s*(.*)$/i, "kategori"],
      [/^faktor penyebab\s*:\s*(.*)$/i, "cause"],
      [/^indikasi risiko\s*:\s*(.*)$/i, "impact"],
      [/^risiko\s*:\s*(.*)$/i, "risk"],
      [/^rekomendasi(?: internal audit)?\s*:\s*(.*)$/i, "recommendation"],
      [/^tanggapan manajemen\s*:\s*(.*)$/i, "management_response"],
      [/^action plan(?: management)?\s*:\s*(.*)$/i, "action_plan"],
    ];
    const hit = labelled.find(([re]) => re.test(paraText));
    if (hit) {
      appendField(current.fields, hit[1], paraText.replace(hit[0], "$1"));
      if (hit[1] === "action_plan") currentField = "action";
      current.hasField = true;
      continue;
    }

    if (current.mode === "template") {
      if (currentField === "temuan") {
        if (!current.titleParaText) current.titleParaText = paraText;
      } else if (currentField && FIELD_BY_HEADING[currentField]) {
        appendField(current.fields, FIELD_BY_HEADING[currentField], paraText);
        current.hasField = true;
      }
    } else if (!current.titleParaText) {
      current.titleParaText = paraText;
    }
  }

  const drafts: Array<Record<string, unknown>> = [];
  for (const block of blocks) {
    if (!block.hasField) continue;
    const f = block.fields;
    let title = block.mode === "template" ? cleanField(block.titleParaText) : cleanField(block.headingTitle);
    if (block.mode === "template" && !title) title = "";
    let impact = f.impact ?? "";
    let riskRaw = f.risk ?? "";
    if (/^(tinggi|menengah|rendah)$/i.test(impact.trim())) {
      riskRaw = riskRaw || impact.trim();
      impact = "";
    }
    const riskMatch = /(Tinggi|Menengah|Rendah)/i.exec(riskRaw || impact);
    const riskLevel = riskMatch ? riskMatch[1][0].toUpperCase() + riskMatch[1].slice(1).toLowerCase() : "";
    const index = drafts.length + 1;
    drafts.push({
      finding_key: block.findingKey || `fk-${index}`,
      title: title.slice(0, 300),
      kategori: cleanField((f.kategori ?? "").split("\n")[0]),
      cause: f.cause ?? "",
      impact,
      risk_level: riskLevel,
      recommendation: f.recommendation ?? "",
      management_response: f.management_response ?? "",
      action_plan: f.action_plan ?? "",
      pic_name: f.pic_name ?? "",
      target_date: parseTargetDate(f.target_date ?? ""),
      sort_order: index,
    });
  }
  return drafts;
}
