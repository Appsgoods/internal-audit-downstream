// Batas upload (Bab 11) - dipakai Langkah 2, disiapkan sekarang sesuai Bab 16
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"] as const;

export function validateUpload(contentType: string | null, size: number): string | null {
  if (!contentType) return "Tipe file tidak dikenali";
  if (!ALLOWED_MIME.includes(contentType as (typeof ALLOWED_MIME)[number])) {
    return "Hanya file PDF, JPG, atau PNG yang diizinkan";
  }
  if (size > MAX_UPLOAD_BYTES) return "Ukuran file maksimal 10MB";
  return null; // OK
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Validasi YYYY-MM-DD (tanggal kalender)
export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = Date.parse(date);
  return !isNaN(t);
}
