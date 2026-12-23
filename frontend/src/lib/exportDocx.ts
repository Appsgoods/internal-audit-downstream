import JSZip from "jszip";

// Export Word (.docx) dari TipTap JSON, dibuat di browser.
// Word/PDF bukan sumber kebenaran: sumber tetap TipTap JSON.

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type Mark = { type: string };
type Node = { type?: string; text?: string; marks?: Mark[]; content?: Node[]; attrs?: Record<string, unknown> };

function run(text: string, marks: Mark[] = []): string {
  const props: string[] = [];
  for (const mark of marks) {
    if (mark.type === "bold") props.push("<w:b/>");
    else if (mark.type === "italic") props.push("<w:i/>");
    else if (mark.type === "underline") props.push('<w:u w:val="single"/>');
    else if (mark.type === "strike") props.push("<w:strike/>");
  }
  const rPr = props.length ? `<w:rPr>${props.join("")}</w:rPr>` : "";
  return `<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
}

function inlineRuns(node: Node): string {
  if (!node) return "";
  if (node.type === "text") return run(String(node.text ?? ""), node.marks ?? []);
  if (node.type === "hardBreak") return "<w:r><w:br/></w:r>";
  return (node.content ?? []).map(inlineRuns).join("");
}

function paragraph(node: Node, prefix = ""): string {
  const style = node.type === "heading" ? `Heading${Math.min(3, Math.max(1, Number(node.attrs?.level) || 1))}` : "";
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  const content = prefix ? run(prefix) + inlineRuns(node) : inlineRuns(node);
  return `<w:p>${pPr}${content}</w:p>`;
}

function table(node: Node): string {
  const rows = (node.content ?? []).filter((row) => row.type === "tableRow");
  const rowCells = rows.map((row) =>
    (row.content ?? []).filter((cell) => cell.type === "tableCell" || cell.type === "tableHeader")
  );
  const span = (cell: Node, key: string) => Math.max(1, Math.min(20, Number(cell.attrs?.[key]) || 1));
  const gridWidth = Math.max(1, ...rowCells.map((cells) => cells.reduce((sum, cell) => sum + span(cell, "colspan"), 0)));

  // Lacak cell yang masih berjalan ke baris berikutnya (rowspan).
  let carries: Array<{ col: number; colspan: number; remaining: number }> = [];
  const trs = rowCells.map((cells) => {
    const nextCarries: typeof carries = [];
    const out: string[] = [];
    let col = 0;
    let index = 0;
    while (col < gridWidth) {
      const carry = carries.find((item) => item.col === col);
      if (carry) {
        out.push(`<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${carry.colspan > 1 ? `<w:gridSpan w:val="${carry.colspan}"/>` : ""}<w:vMerge/></w:tcPr><w:p/></w:tc>`);
        if (carry.remaining - 1 > 0) nextCarries.push({ ...carry, remaining: carry.remaining - 1 });
        col += carry.colspan;
        continue;
      }
      const cell = cells[index++];
      if (!cell) break;
      const colspan = span(cell, "colspan");
      const rowspan = span(cell, "rowspan");
      const inner = (cell.content ?? []).map((child) => renderNode(child)).join("");
      const spanXml = colspan > 1 ? `<w:gridSpan w:val="${colspan}"/>` : "";
      const mergeXml = rowspan > 1 ? '<w:vMerge w:val="restart"/>' : "";
      out.push(`<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${spanXml}${mergeXml}</w:tcPr>${inner || "<w:p/>"}</w:tc>`);
      if (rowspan > 1) nextCarries.push({ col, colspan, remaining: rowspan - 1 });
      col += colspan;
    }
    carries = nextCarries;
    return `<w:tr>${out.join("")}</w:tr>`;
  }).join("");

  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>
    <w:top w:val="single" w:sz="4" w:color="auto"/><w:left w:val="single" w:sz="4" w:color="auto"/>
    <w:bottom w:val="single" w:sz="4" w:color="auto"/><w:right w:val="single" w:sz="4" w:color="auto"/>
    <w:insideH w:val="single" w:sz="4" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:color="auto"/>
  </w:tblBorders></w:tblPr>${trs}</w:tbl>`;
}
function renderNode(node: Node, listPrefix = ""): string {
  if (!node || typeof node !== "object") return "";
  switch (node.type) {
    case "doc":
      return (node.content ?? []).map((child) => renderNode(child)).join("");
    case "paragraph":
    case "heading":
      return paragraph(node, listPrefix);
    case "bulletList":
      return (node.content ?? []).map((item) => (item.content ?? []).map((child, i) => renderNode(child, i === 0 ? "• " : "")).join("")).join("");
    case "orderedList":
      return (node.content ?? []).map((item, index) => (item.content ?? []).map((child, i) => renderNode(child, i === 0 ? `${index + 1}. ` : "")).join("")).join("");
    case "table":
      return table(node);
    case "blockquote":
      return (node.content ?? []).map((child) => paragraph(child, "> ")).join("");
    case "horizontalRule":
      return "<w:p><w:pPr><w:pBdr><w:bottom w:val=\"single\" w:sz=\"6\" w:color=\"auto\"/></w:pBdr></w:pPr></w:p>";
    default:
      return (node.content ?? []).map((child) => renderNode(child)).join("");
  }
}

export async function buildDocxFromTiptap(json: unknown): Promise<Blob> {
  const root = (json ?? {}) as Node;
  const body = renderNode(root);
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${body}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1701" w:header="720" w:footer="720"/>
    </w:sectPr>
  </w:body>
</w:document>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`);
  zip.file("word/document.xml", documentXml);
  const bytes = await zip.generateAsync({ type: "uint8array" });
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
}
