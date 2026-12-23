import type { Context } from "hono";

// Cache API (caches.default) untuk respons baca yang jarang berubah.
// Hanya data non-sensitif yang boleh di-cache dengan key global; data per
// pengguna wajib memasukkan user id/role ke dalam key.

export const CACHE_KEYS = {
  branding: "branding:public:v1",
} as const;

/** Epoch sesi per user: dihapus saat session_version berubah. */
export const sessionEpochKey = (userId: string) => `session-epoch:${userId}`;
export const sessionRowKey = (userId: string, epoch: number, tokenHash: string) =>
  `session:${userId}:${epoch}:${tokenHash}`;

function cacheRequest(c: Context<any>, key: string): Request {
  const url = new URL(c.req.url);
  url.pathname = `/__cache/${key}`;
  url.search = "";
  return new Request(url.toString(), { method: "GET" });
}

export async function cacheGetJson<T>(c: Context<any>, key: string): Promise<T | null> {
  try {
    const hit = await caches.default.match(cacheRequest(c, key));
    if (!hit) return null;
    return (await hit.json()) as T;
  } catch {
    return null;
  }
}

export async function cachePutJson(c: Context<any>, key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    const response = new Response(JSON.stringify(value), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": `max-age=${Math.max(1, Math.floor(ttlSeconds))}`,
      },
    });
    await caches.default.put(cacheRequest(c, key), response);
  } catch {
    /* cache bersifat best-effort: kegagalan tidak boleh menggagalkan request */
  }
}

export async function cacheDelete(c: Context<any>, key: string): Promise<void> {
  try {
    await caches.default.delete(cacheRequest(c, key));
  } catch {
    /* abaikan */
  }
}
