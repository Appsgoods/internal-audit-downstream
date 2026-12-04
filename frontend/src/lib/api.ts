// Klien API — semua request lewat sini
const API_URL = 'https://ia-ds-backend.yudatriutomo6.workers.dev';

export function getToken() { return localStorage.getItem('token'); }
export function setToken(t: string) { localStorage.setItem('token', t); }
export function clearToken() { localStorage.removeItem('token'); }
export function getUser() {
  const raw = localStorage.getItem('user');
  return raw ? JSON.parse(raw) : null;
}
export function setUser(u: any) { localStorage.setItem('user', JSON.stringify(u)); }
export function clearUser() { localStorage.removeItem('user'); }

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as any || {}),
  };

  // JIKA ADA TOKEN, KIRIM KE BACKEND
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Terjadi kesalahan sistem' }));
    throw new Error(err.error || 'Terjadi kesalahan');
  }
  return res.json();
}
