// Deteksi temuan dari TipTap JSON (dipisah agar mudah diuji tanpa route/D1).

export function tiptapText(node: any): string {
  if (!node) return "";
  if (node.type === "text") return String(node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  const inner = Array.isArray(node.content) ? node.content.map(tiptapText).join("") : "";
  return node.type === "paragraph" || node.type === "heading" ? inner + "\n" : inner;
}

function afterLabel(text: string, label: RegExp): string {
  const match = label.exec(text);
  if (!match) return "";
  const rest = text.slice(match.index + match[0].length);
  const stop = /\n\s*(?:Kategori|Faktor Penyebab|Indikasi Risiko|Rekomendasi|Tanggapan Manajemen|Action Plan)\b/i.exec(rest);
  return (stop ? rest.slice(0, stop.index) : rest).trim().slice(0, 10000);
}

/** Deteksi temuan dari TipTap JSON: heading yang diikuti label standar temuan. */
export function detectFindingDrafts(contentJson: any): Array<Record<string, unknown>> {
  const nodes = Array.isArray(contentJson?.content) ? contentJson.content : [];
  const drafts: Array<Record<string, unknown>> = [];
  let index = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    if (node?.type !== "heading") continue;
    const title = tiptapText(node).trim();
    if (!title) continue;
    let section = "";
    for (let j = i + 1; j < nodes.length && nodes[j]?.type !== "heading"; j++) section += "\n" + tiptapText(nodes[j]);
    if (!node?.attrs?.findingKey && !/faktor penyebab|indikasi risiko|action plan/i.test(section)) continue;
    index++;
    const risk = /indikasi risiko\s*[:\-]?\s*(Tinggi|Menengah|Rendah)/i.exec(section);
    drafts.push({
      finding_key: String(node?.attrs?.findingKey || `fk-${index}`),
      title: title.slice(0, 300),
      cause: afterLabel(section, /faktor penyebab\s*[:\-]?/i),
      impact: afterLabel(section, /indikasi risiko\s*[:\-]?/i),
      risk_level: risk ? risk[1][0].toUpperCase() + risk[1].slice(1).toLowerCase() : "",
      kategori: (afterLabel(section, /kategori\s*[:\-]?/) || "").split("\n")[0].trim().slice(0, 120),
      recommendation: afterLabel(section, /rekomendasi(?:\s+internal audit)?\s*[:\-]?/i),
      management_response: afterLabel(section, /tanggapan manajemen\s*[:\-]?/i),
      action_plan: afterLabel(section, /action plan(?:\s+management)?\s*[:\-]?/i),
      sort_order: index,
    });
  }
  return drafts;
}

