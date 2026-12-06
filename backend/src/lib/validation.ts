export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_MIME = [
  "application/pdf",
  "image/jpeg", "image/png", "image/webp",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"
];

export function validateUpload(contentType: string | null, size: number): string | null {
  if (!contentType) return "Tipe file tidak dikenali";
  if (!ALLOWED_MIME.includes(contentType)) {
    return "Hanya file PDF, Excel, Word, PPT, atau Gambar yang diizinkan";
  }
  if (!Number.isFinite(size) || size <= 0) return "File kosong atau ukuran file tidak valid";
  if (size > MAX_UPLOAD_BYTES) return "Ukuran file maksimal 10MB";
  return null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split("-").map(Number);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}