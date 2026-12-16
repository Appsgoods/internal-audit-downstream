// Pengiriman email transaksional lewat HTTP API Resend.
// Fitur email hanya aktif bila RESEND_API_KEY dan EMAIL_FROM diisi (secret
// Worker). Bila belum dikonfigurasi, semua fungsi di sini no-op dan alur
// aplikasi tetap berjalan seperti sebelumnya (reset via Admin, notifikasi
// hanya di dalam aplikasi) — kegagalan kirim tidak pernah melempar error
// ke alur utama pemanggil.

export type EmailEnv = {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  APP_BASE_URL?: string;
};

export type OutgoingEmail = {
  to: string;
  subject: string;
  text: string;
};

const RESEND_ENDPOINT = "https://api.resend.com/emails";

/** Origin frontend produksi bawaan bila APP_BASE_URL tidak dikonfigurasi. */
export const DEFAULT_APP_BASE_URL = "https://internal-audit-downstream.pages.dev";

export function isEmailConfigured(env?: EmailEnv | null): boolean {
  return Boolean(env?.RESEND_API_KEY?.trim() && env?.EMAIL_FROM?.trim());
}

/**
 * URL dasar frontend untuk tautan pada email/halaman reset.
 * Urutan: APP_BASE_URL (konfigurasi) → header Origin pemanggil → origin
 * request → default Pages produksi. Origin Worker (workers.dev) tidak
 * dipakai bila ada Origin browser, karena SPA tinggal di origin frontend.
 */
export function resolveAppBaseUrl(
  env?: EmailEnv | null,
  originHeader?: string | null,
  requestOrigin?: string | null
): string {
  const configured = env?.APP_BASE_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  const origin = originHeader?.trim().replace(/\/+$/, "");
  if (origin && /^https?:\/\//.test(origin)) return origin;
  const fallback = requestOrigin?.trim().replace(/\/+$/, "");
  if (fallback && /^https?:\/\//.test(fallback)) return fallback;
  return DEFAULT_APP_BASE_URL;
}

export async function sendEmail(env: EmailEnv | undefined, mail: OutgoingEmail): Promise<boolean> {
  if (!isEmailConfigured(env) || !env) return false;
  const to = mail.to.trim();
  if (!to.includes("@")) return false;
  try {
    const res = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: env.EMAIL_FROM!.trim(),
        to: [to],
        subject: mail.subject,
        text: mail.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`sendEmail gagal (${res.status}): ${detail.slice(0, 300)}`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("sendEmail gagal:", error);
    return false;
  }
}

/** Email pendamping satu notifikasi in-app (judul = subjek, isi + tautan detail). */
export async function sendNotificationEmail(
  env: EmailEnv | undefined,
  to: string | null | undefined,
  title: string,
  message: string,
  findingId?: string | null
): Promise<boolean> {
  if (!env || !to) return false;
  const base = resolveAppBaseUrl(env);
  const link = findingId ? `${base}/findings?open=${encodeURIComponent(findingId)}` : base;
  return sendEmail(env, {
    to,
    subject: `[IA-DS] ${title}`,
    text: `${message}\n\nLihat detail di IA-DS: ${link}\n\nEmail ini dikirim otomatis oleh sistem IA-DS. Notifikasi yang sama juga tersedia di Pusat Notifikasi aplikasi.`,
  });
}
