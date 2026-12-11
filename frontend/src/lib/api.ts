const RAW_API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? "";
export const API_BASE = RAW_API_URL.trim().replace(/\/+$/, "");
export const isApiConfigured = import.meta.env.DEV || API_BASE.length > 0;
const TOKEN_KEY = "ia_ds_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T = unknown>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  if (!isApiConfigured) {
    throw new Error(
      "Konfigurasi VITE_API_URL belum diisi. Atur URL backend Workers pada environment Cloudflare Pages."
    );
  }

  const token = getToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const res = await fetch(`${API_BASE}${normalizedPath}`, { ...init, headers });
  const text = await res.text();
  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.toLowerCase().includes("application/json");

  let data: Record<string, unknown> | null = null;
  if (text) {
    if (!isJson) {
      if (!res.ok) {
        throw new Error(`Gagal memproses (${res.status}): respons server bukan JSON`);
      }
      throw new Error(
        "Respons server bukan JSON (kemungkinan mengarah ke domain frontend). Periksa konfigurasi VITE_API_URL."
      );
    }
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(
        res.ok
          ? "Respons JSON dari server tidak valid"
          : `Gagal memproses (${res.status}): respons server tidak valid`
      );
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data.message === "string" && data.message) ||
      `Gagal memproses (${res.status})`;
    throw new Error(message);
  }

  if (data === null) {
    throw new Error("Respons server kosong");
  }

  return data as T;
}
