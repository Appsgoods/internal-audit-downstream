// Helper validasi upload file — dipakai penuh di Langkah 2.
export const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_SIZE = 10 * 1024 * 1024; // 10 MB

export function validateUpload(file: { size: number; type: string }): { ok: boolean; error?: string } {
  if (file.size > MAX_SIZE) {
    return { ok: false, error: 'Ukuran file maksimal 10 MB' };
  }
  if (!ALLOWED_MIME.includes(file.type)) {
    return { ok: false, error: 'Hanya file PDF, JPG, atau PNG yang diperbolehkan' };
  }
  return { ok: true };
}
