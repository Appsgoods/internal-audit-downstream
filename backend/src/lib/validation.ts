export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const ALLOWED_UPLOADS: Record<string, { ext: string; signatures: Array<(bytes: Uint8Array) => boolean> }> = {
  "application/pdf": { ext: "pdf", signatures: [(b) => startsWithAscii(b, "%PDF-")] },
  "image/jpeg": { ext: "jpg", signatures: [(b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff] },
  "image/png": { ext: "png", signatures: [(b) => b[0] === 0x89 && startsWithAscii(b.slice(1, 4), "PNG")] },
  "image/webp": { ext: "webp", signatures: [(b) => startsWithAscii(b.slice(0, 4), "RIFF") && startsWithAscii(b.slice(8, 12), "WEBP")] },
  "application/msword": { ext: "doc", signatures: [(b) => isOle(b)] },
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": { ext: "docx", signatures: [(b) => isZip(b)] },
  "application/vnd.ms-excel": { ext: "xls", signatures: [(b) => isOle(b)] },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", signatures: [(b) => isZip(b)] },
  "application/vnd.ms-powerpoint": { ext: "ppt", signatures: [(b) => isOle(b)] },
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": { ext: "pptx", signatures: [(b) => isZip(b)] },
};

export const ALLOWED_MIME = Object.keys(ALLOWED_UPLOADS);

function startsWithAscii(bytes: Uint8Array, text: string) {
  for (let i = 0; i < text.length; i++) {
    if (bytes[i] !== text.charCodeAt(i)) return false;
  }
  return true;
}
function isZip(bytes: Uint8Array) {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
    && (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08);
}
function isOle(bytes: Uint8Array) {
  return bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0
    && bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1;
}

export function validateUpload(contentType: string | null, size: number): string | null {
  if (!contentType) return "Tipe file tidak dikenali";
  if (!ALLOWED_UPLOADS[contentType]) {
    return "Hanya file PDF, Excel, Word, PPT, atau Gambar yang diizinkan";
  }
  if (!Number.isFinite(size) || size <= 0) return "File kosong atau ukuran file tidak valid";
  if (size > MAX_UPLOAD_BYTES) return "Ukuran file maksimal 10MB";
  return null;
}

export function validateUploadFileName(name: string, contentType: string): string | null {
  const safe = name.trim();
  if (!safe) return "Nama file tidak valid";
  if (safe.length > 255) return "Nama file terlalu panjang";
  if (safe.includes("/") || safe.includes("\\") || safe.includes("\0")) return "Nama file tidak valid";
  const ext = safe.includes(".") ? safe.split(".").pop()?.toLowerCase() || "" : "";
  const expected = ALLOWED_UPLOADS[contentType]?.ext;
  if (!expected || !ext) return "Ekstensi file tidak diizinkan";
  const allowedExts = contentType === "image/jpeg" ? ["jpg", "jpeg"] : [expected];
  if (!allowedExts.includes(ext)) return "Ekstensi file tidak sesuai tipe file";
  return null;
}

export async function validateUploadSignature(file: File, contentType: string): Promise<string | null> {
  const rule = ALLOWED_UPLOADS[contentType];
  if (!rule) return "Tipe file tidak diizinkan";
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head.length < 4) return "Konten file tidak valid";
  const ok = rule.signatures.some((fn) => fn(head));
  if (!ok) return "Konten file tidak sesuai dengan tipe yang diizinkan";
  return null;
}

export function getSafeUploadExtension(contentType: string, fileName: string): string {
  const ext = fileName.includes(".") ? fileName.split(".").pop()?.toLowerCase() || "" : "";
  if (contentType === "image/jpeg" && (ext === "jpg" || ext === "jpeg")) return ext;
  return ALLOWED_UPLOADS[contentType]?.ext || "bin";
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[\r\n"\\;]/g, "_").slice(0, 255) || "evidence";
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}