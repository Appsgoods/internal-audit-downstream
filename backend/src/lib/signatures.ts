// Utilitas Tanda Tangan Online Internal: validasi PIN, slot penandatangan
// template, dan hash dokumen terkunci (SHA-256 kanonik atas isi dokumen +
// metadata penandatangan yang sudah menandatangani).

export const SIGNATURE_DOC_TYPES = ["surat_tugas", "berita_acara", "tanggapan_manajemen", "lha"] as const;
export type SignatureDocType = (typeof SIGNATURE_DOC_TYPES)[number];

export const SIGNATURE_DOC_TYPE_LABELS: Record<SignatureDocType, string> = {
  surat_tugas: "Surat Tugas",
  berita_acara: "Berita Acara",
  tanggapan_manajemen: "Tanggapan Manajemen",
  lha: "Laporan Hasil Audit",
};

export function isSignatureDocType(value: unknown): value is SignatureDocType {
  return typeof value === "string" && (SIGNATURE_DOC_TYPES as readonly string[]).includes(value);
}

export const ALLOWED_SIGNATURE_IMAGE_TYPES = ["image/png", "image/webp"] as const;
export const MAX_SIGNATURE_BYTES = 1024 * 1024;
export const MAX_DOCUMENT_SIGNERS = 10;

/** PIN tanda tangan: 6–12 digit angka. */
export function validatePin(pin: unknown): string | null {
  if (typeof pin !== "string" || !/^\d{6,12}$/.test(pin)) return "PIN harus 6–12 digit angka";
  return null;
}

export type TemplateSignerSlot = { jabatan: string };

/** Slot penandatangan pada template: [{jabatan}] maks. 10, urutan sesuai array. */
export function sanitizeTemplateSigners(input: unknown): TemplateSignerSlot[] {
  const raw: unknown[] = Array.isArray(input)
    ? input
    : typeof input === "string" && input.trim()
      ? (() => {
          try {
            return JSON.parse(input) as unknown[];
          } catch {
            return [];
          }
        })()
      : [];
  const out: TemplateSignerSlot[] = [];
  for (const item of raw) {
    const jabatan = typeof item === "string" ? item : (item as { jabatan?: unknown })?.jabatan;
    if (typeof jabatan !== "string") continue;
    const cleaned = jabatan.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!cleaned) continue;
    out.push({ jabatan: cleaned });
    if (out.length >= MAX_DOCUMENT_SIGNERS) break;
  }
  return out;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export type HashableSigner = {
  user_id: string;
  user_nama: string;
  jabatan: string | null;
  sign_order: number;
  status: string;
  signed_at: string | null;
  signature_version: string | null;
};

export type HashableDocument = {
  id: string;
  doc_type: string;
  title: string;
  content: string;
  version: number;
  created_by: string | null;
  created_at: string;
};

/** Hash dokumen terkunci: isi dokumen + identitas & waktu tanda tangan. */
export function buildDocumentHashInput(document: HashableDocument, signers: HashableSigner[]): string {
  return canonicalJson({
    id: document.id,
    doc_type: document.doc_type,
    title: document.title,
    content: document.content,
    version: document.version,
    created_by: document.created_by,
    created_at: document.created_at,
    signers: [...signers]
      .sort((a, b) => a.sign_order - b.sign_order)
      .map((s) => ({
        user_id: s.user_id,
        user_nama: s.user_nama,
        jabatan: s.jabatan,
        sign_order: s.sign_order,
        status: s.status,
        signed_at: s.signed_at,
        signature_version: s.signature_version,
      })),
  });
}

export function generateVerifyToken(): string {
  return crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

/** Ringkasan perangkat dari User-Agent untuk audit trail (bukan data pribadi berlebih). */
export function summarizeDevice(userAgent: string | null | undefined): string {
  const ua = String(userAgent || "").slice(0, 400);
  if (!ua) return "Tidak diketahui";
  const os = /Windows/i.test(ua) ? "Windows"
    : /Android/i.test(ua) ? "Android"
    : /iPhone|iPad/i.test(ua) ? "iOS"
    : /Mac OS X/i.test(ua) ? "macOS"
    : /Linux/i.test(ua) ? "Linux"
    : "OS lain";
  const browser = /Edg\//i.test(ua) ? "Edge"
    : /OPR\/|Opera/i.test(ua) ? "Opera"
    : /Chrome\//i.test(ua) ? "Chrome"
    : /Firefox\//i.test(ua) ? "Firefox"
    : /Safari\//i.test(ua) ? "Safari"
    : "Browser lain";
  return `${os} · ${browser}`;
}
