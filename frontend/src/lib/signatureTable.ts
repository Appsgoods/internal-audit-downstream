// Tabel tanda tangan dinamis untuk dokumen editor A4. Sumber data satu-satunya
// adalah document_signatures (bukan placeholder statis). Node yang dihasilkan
// mengikuti skema TipTap table agar dapat disisipkan ke dokumen dan diuji di Node.

export type SignatureTableSignature = {
  slot?: string | null;
  sign_order?: number | null;
  signer_name?: string | null;
  signer_role?: string | null;
  status?: string | null;
  signed_at?: string | null;
  signature_method?: string | null;
  acting_as?: string | null;
  delegation_id?: string | null;
  signature_image?: string | null;
};

export type SignatureTableSlot = {
  slot: string;
  label?: string | null;
  sort_order?: number | null;
  min_signers?: number | null;
  max_signers?: number | null;
};

type JsonNode = Record<string, unknown>;

const SLOT_LABELS_ID: Record<string, string> = {
  prepared: "Disusun oleh",
  reviewed: "Diperiksa oleh",
  verified: "Diverifikasi oleh",
  approved: "Disetujui oleh",
  received: "Diterima oleh",
  committed: "Berkomitmen",
  acknowledged: "Diketahui oleh",
  issued: "Diterbitkan",
};

const LEGACY_LABELS_ID: Record<string, string> = {
  "prepared by": "Disusun oleh",
  "reviewed by": "Diperiksa oleh",
  "verified by": "Diverifikasi oleh",
  "approved by": "Disetujui oleh",
  "received by": "Diterima oleh",
  "committed by": "Berkomitmen",
  "acknowledged by": "Diketahui oleh",
  "issued by": "Diterbitkan",
};

const SLOT_RANK: Record<string, number> = {
  prepared: 1, reviewed: 2, verified: 2, approved: 3,
  received: 4, committed: 1, acknowledged: 4, issued: 1,
};

const DEFAULT_SLOTS: SignatureTableSlot[] = [
  { slot: "prepared", label: "Disusun oleh", sort_order: 1, min_signers: 1, max_signers: 5 },
  { slot: "reviewed", label: "Diperiksa oleh", sort_order: 2, min_signers: 1, max_signers: 2 },
  { slot: "approved", label: "Disetujui oleh", sort_order: 3, min_signers: 1, max_signers: 1 },
  { slot: "received", label: "Diterima oleh", sort_order: 4, min_signers: 0, max_signers: 3 },
];

/**
 * Label slot berbahasa Indonesia. Label kustom yang dibuat admin tetap dipakai
 * bila bukan label bawaan Inggris lama (Prepared by, dst.).
 */
export function signatureSlotLabel(slot: string | null | undefined, fallback?: string | null): string {
  const key = String(slot ?? "").trim();
  if (SLOT_LABELS_ID[key]) return SLOT_LABELS_ID[key];
  const raw = String(fallback ?? "").trim();
  if (raw && LEGACY_LABELS_ID[raw.toLowerCase()]) return LEGACY_LABELS_ID[raw.toLowerCase()];
  return raw || "Penandatangan";
}

export function signatureStatusLabel(status: string | null | undefined): string {
  if (status === "signed") return "Ditandatangani";
  if (status === "rejected") return "Ditolak";
  return "Belum Ditandatangani";
}

export function signatureCapLabel(status: string | null | undefined, fallback?: string): string {
  if (status === "signed") return "Ditandatangani";
  if (status === "rejected") return "Ditolak";
  if (fallback?.trim()) return fallback;
  return "Belum ditandatangani";
}

export function signatureMethodLabel(method: string | null | undefined): string {
  if (method === "upload_basah") return "Scan basah";
  if (method === "otp_email") return "OTP email";
  if (method === "digital") return "Digital";
  return "";
}

export function signatureDateLabel(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

function slotRankOf(slot: string | null | undefined): number {
  return SLOT_RANK[String(slot ?? "prepared")] ?? 99;
}

function normalizeSlots(slots: SignatureTableSlot[] | undefined): SignatureTableSlot[] {
  const cleaned = (slots ?? [])
    .filter((item) => item && typeof item.slot === "string" && item.slot.trim())
    .map((item, index) => ({
      ...item,
      slot: item.slot.trim(),
      sort_order: item.sort_order ?? index + 1,
    }));
  if (!cleaned.length) return DEFAULT_SLOTS;
  return cleaned.sort((a, b) =>
    (Number(a.sort_order) || 999) - (Number(b.sort_order) || 999)
    || slotRankOf(a.slot) - slotRankOf(b.slot)
    || a.slot.localeCompare(b.slot)
  );
}

function paragraph(text: string, options: { bold?: boolean; italic?: boolean; center?: boolean } = {}): JsonNode {
  const marks: JsonNode[] = [];
  if (options.bold) marks.push({ type: "bold" });
  if (options.italic) marks.push({ type: "italic" });
  const content = text
    ? [{ type: "text", text, ...(marks.length ? { marks } : {}) }]
    : [];
  return {
    type: "paragraph",
    ...(options.center ? { attrs: { textAlign: "center" } } : {}),
    content,
  };
}

function tableCell(paragraphs: JsonNode[]): JsonNode {
  return { type: "tableCell", content: paragraphs };
}

function emptyCell(): JsonNode {
  return tableCell([paragraph("")]);
}

type CellInput = {
  slot: string;
  label: string;
  name: string;
  status: string;
  signedAt?: string | null;
  method?: string | null;
  actingAs?: string | null;
  delegationId?: string | null;
};

function buildCell(input: CellInput, defaultName?: string): JsonNode {
  const signed = input.status === "signed";
  const rejected = input.status === "rejected";
  const name = (input.name ?? defaultName ?? "Belum ada penandatangan").trim();
  const paragraphs: JsonNode[] = [
    paragraph(input.label, { bold: true, center: true }),
    paragraph(name, { center: true }),
    paragraph(signatureCapLabel(input.status, input.status === "pending" ? undefined : undefined), { bold: true, center: true }),
  ];
  const meta: string[] = [];
  if (signed) {
    const date = signatureDateLabel(input.signedAt);
    if (date) meta.push(date);
    const method = signatureMethodLabel(input.method);
    if (method) meta.push(method);
  }
  if (input.actingAs) {
    meta.push(`Acting ${input.actingAs}${input.delegationId ? ` · Ref. Delegasi ${String(input.delegationId).slice(0, 8)}` : ""}`);
  }
  if (meta.length) {
    paragraphs.push(paragraph(meta.join(" · "), { italic: true, center: true }));
  }
  return tableCell(paragraphs);
}

/**
 * Bangun node tabel TipTap berisi penandatangan aktual dari
 * document_signatures. Bila TTD belum ditetapkan, slot konfigurasi tetap
 * ditampilkan sebagai sel kosong berstatus BELUM DITANDATANGANI.
 */
export function buildSignatureTableNode(
  signatures: SignatureTableSignature[] | undefined,
  slots?: SignatureTableSlot[],
): JsonNode {
  const configs = normalizeSlots(slots);
  const slotOrder = new Map(configs.map((config, index) => [config.slot, index]));
  const rows = [...(signatures ?? [])]
    .filter((row) => row && typeof row === "object")
    .sort((a, b) => {
      const slotA = String(a.slot ?? "prepared");
      const slotB = String(b.slot ?? "prepared");
      const configA = slotOrder.get(slotA) ?? 999;
      const configB = slotOrder.get(slotB) ?? 999;
      return configA - configB
        || slotRankOf(slotA) - slotRankOf(slotB)
        || (Number(a.sign_order) || 0) - (Number(b.sign_order) || 0);
    });
  const hasAnySignature = rows.some((row) => String(row.signer_name ?? "").trim().length > 0);
  const cells: JsonNode[] = [];
  const seenSlots = new Set<string>();

  for (const config of configs) {
    seenSlots.add(config.slot);
    const slotRows = rows.filter((row) => String(row.slot ?? "prepared") === config.slot);
    if (slotRows.length) {
      for (const row of slotRows) {
        cells.push(buildCell({
          slot: config.slot,
          label: signatureSlotLabel(config.slot, config.label ?? row.signer_role),
          name: String(row.signer_name ?? ""),
          status: String(row.status ?? "pending"),
          signedAt: row.signed_at,
          method: row.signature_method,
          actingAs: row.acting_as,
          delegationId: row.delegation_id,
        }));
      }
    } else if (!hasAnySignature || Number(config.min_signers ?? 0) > 0) {
      cells.push(buildCell({
        slot: config.slot,
        label: signatureSlotLabel(config.slot, config.label),
        name: "Belum ada penandatangan",
        status: "pending",
      }));
    }
  }

  for (const row of rows) {
    const slot = String(row.slot ?? "prepared");
    if (seenSlots.has(slot)) continue;
    cells.push(buildCell({
      slot,
      label: signatureSlotLabel(slot, row.signer_role),
      name: String(row.signer_name ?? ""),
      status: String(row.status ?? "pending"),
      signedAt: row.signed_at,
      method: row.signature_method,
      actingAs: row.acting_as,
      delegationId: row.delegation_id,
    }));
  }

  const colCount = Math.min(4, Math.max(1, cells.length));
  const tableRows: JsonNode[] = [];
  for (let index = 0; index < cells.length; index += colCount) {
    const rowCells = cells.slice(index, index + colCount);
    while (rowCells.length < colCount) rowCells.push(emptyCell());
    tableRows.push({ type: "tableRow", content: rowCells });
  }
  if (!tableRows.length) {
    tableRows.push({ type: "tableRow", content: [emptyCell()] });
  }
  return { type: "table", content: tableRows };
}

function nodeText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const current = node as { type?: string; text?: string; content?: unknown[] };
  if (current.type === "text") return String(current.text ?? "");
  const inner = Array.isArray(current.content) ? current.content.map(nodeText).join("\n") : "";
  return current.type === "paragraph" || current.type === "heading" ? inner : inner;
}

function compactText(node: unknown): string {
  return nodeText(node).replace(/\s+/g, " ").trim().toLowerCase();
}

/** Kenali tabel tanda tangan, baik placeholder lama maupun hasil generate dinamis. */
export function isSignatureTableNode(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const typed = node as { type?: string };
  if (typed.type !== "table") return false;
  const text = compactText(node);
  return [
    "disusun oleh",
    "diketahui oleh",
    "diperiksa oleh",
    "disetujui oleh",
    "diterima oleh",
    "belum ditandatangani",
  ].some((keyword) => text.includes(keyword));
}

/**
 * Sidik jari isi tabel (teks + jumlah sel per baris) untuk mencegah
 * penggantian node bolak-balik saat data signature tidak berubah.
 */
export function signatureTableFingerprint(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const typed = node as { type?: string; content?: unknown[] };
  const rows = Array.isArray(typed.content)
    ? typed.content.map((row) => {
      const rowNode = row as { content?: unknown[] };
      return Array.isArray(rowNode.content) ? rowNode.content.length : 0;
    })
    : [];
  return JSON.stringify({ type: typed.type ?? "", text: compactText(node), rows });
}

/** Ambil node tabel tanda tangan di doc TipTap (null bila belum ada). */
export function docSignatureTableNode(doc: unknown): unknown {
  if (!doc || typeof doc !== "object") return null;
  const root = doc as { content?: unknown[] };
  if (!Array.isArray(root.content)) return null;
  return root.content.find((node) => isSignatureTableNode(node)) ?? null;
}

export function docSignatureTableFingerprint(doc: unknown): string | null {
  const node = docSignatureTableNode(doc);
  return node ? signatureTableFingerprint(node) : null;
}

/**
 * Ganti node tabel tanda tangan di doc TipTap dengan node yang baru.
 * Bila doc belum punya tabel tanda tangan, tabel baru disisipkan di akhir.
 */
export function replaceSignatureTableNode(doc: unknown, tableNode: unknown): unknown {
  if (!doc || typeof doc !== "object") return doc;
  const root = doc as { type?: unknown; content?: unknown[] };
  if (!Array.isArray(root.content)) return doc;
  const content = root.content.slice();
  const index = content.findIndex((node) => isSignatureTableNode(node));
  if (index >= 0) {
    content[index] = tableNode;
  } else {
    content.push(tableNode);
  }
  return { ...root, content };
}

/**
 * Sinkron tabel tanda tangan di doc TipTap: hasilnya sama dengan doc
 * awal (referensi identik) bila tabel belum berubah, sehingga pemanggil
 * tidak perlu menimpa konten editor.
 */
export function syncSignatureTableDoc(
  doc: unknown,
  signatures: SignatureTableSignature[],
  slots?: SignatureTableSlot[],
): unknown {
  const tableNode = buildSignatureTableNode(signatures, slots);
  const next = replaceSignatureTableNode(doc, tableNode);
  if (docSignatureTableFingerprint(doc) === docSignatureTableFingerprint(next)) return doc;
  return next;
}
