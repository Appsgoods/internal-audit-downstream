// Pengaturan branding (white-label) aplikasi: nama perusahaan, nama aplikasi,
// teks login/footer, warna latar, serta logo & gambar latar yang diunggah
// Super Admin. Tersimpan sebagai satu baris JSON pada app_settings dengan
// key "branding" (pola yang sama dengan pengaturan tampilan "display").
// Teks & metadata boleh dibaca publik (halaman login membutuhkannya sebelum
// pengguna masuk); berkas gambar disimpan di R2 dan hanya metadata-nya yang
// ada di tabel ini.

export type BrandingImageMeta = {
  key: string;
  content_type: string;
  size_bytes: number;
  version: string;
  updated_at: string;
};

export type BrandingSettings = {
  company_name: string;
  /** Kota perusahaan untuk baris kota/tanggal pada dokumen resmi. */
  company_city: string;
  app_name: string;
  app_subtitle: string;
  login_title: string;
  login_title_highlight: string;
  login_description: string;
  footer_text: string;
  app_background_color: string;
  /** Warna utama tema; kosong = default navy/biru design system. */
  primary_color: string;
  logo: BrandingImageMeta | null;
  login_background: BrandingImageMeta | null;
  app_background: BrandingImageMeta | null;
};

/** Bentuk aman untuk dikirim ke klien: tanpa kunci objek R2 internal. */
export type PublicBrandingImage = {
  version: string;
  content_type: string;
  size_bytes: number;
  updated_at: string;
};

export type PublicBrandingSettings = Omit<BrandingSettings, "logo" | "login_background" | "app_background"> & {
  logo: PublicBrandingImage | null;
  login_background: PublicBrandingImage | null;
  app_background: PublicBrandingImage | null;
};

export const BRANDING_IMAGE_FIELDS = ["logo", "login_background", "app_background"] as const;
export type BrandingImageField = (typeof BRANDING_IMAGE_FIELDS)[number];

export const ALLOWED_BRANDING_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const DEFAULT_BRANDING: BrandingSettings = {
  company_name: "Internal Audit — Downstream",
  company_city: "",
  app_name: "IA-DS",
  app_subtitle: "Internal Audit",
  login_title: "Kendali tindak lanjut audit dalam satu tempat.",
  login_title_highlight: "satu tempat.",
  login_description:
    "Pantau temuan, tindak lanjut PIC, bukti pendukung, dan proses verifikasi secara transparan dan akuntabel.",
  footer_text: "IA-DS v1.0.0 · Edisi 2026",
  app_background_color: "",
  primary_color: "",
  logo: null,
  login_background: null,
  app_background: null,
};

const TEXT_LIMITS = {
  company_name: 120,
  company_city: 120,
  app_name: 60,
  app_subtitle: 80,
  login_title: 160,
  login_title_highlight: 80,
  login_description: 300,
  footer_text: 160,
} as const;

export type BrandingTextField = keyof typeof TEXT_LIMITS;
export const BRANDING_TEXT_FIELDS = Object.keys(TEXT_LIMITS) as BrandingTextField[];

export type BrandingPatch = Partial<Record<BrandingTextField, string>> & {
  app_background_color?: string;
  primary_color?: string;
};

function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // Karakter kontrol (termasuk baris baru) diganti spasi lalu diringkas.
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizeHexColor(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  return null;
}

/**
 * Validasi tambalan teks dari Admin. Hanya field yang dikenal yang diterima;
 * field wajib (nama aplikasi) tidak boleh dikosongkan.
 */
export function sanitizeBrandingPatch(input: unknown): { patch: BrandingPatch; errors: string[] } {
  const patch: BrandingPatch = {};
  const errors: string[] = [];
  if (!input || typeof input !== "object") {
    return { patch, errors: ["Data branding tidak valid"] };
  }
  const body = input as Record<string, unknown>;
  for (const field of BRANDING_TEXT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const cleaned = cleanText(body[field]);
    if (cleaned === null) {
      errors.push(`Field ${field} harus berupa teks`);
      continue;
    }
    if (cleaned.length > TEXT_LIMITS[field]) {
      errors.push(`Field ${field} maksimal ${TEXT_LIMITS[field]} karakter`);
      continue;
    }
    if (field === "app_name" && !cleaned) {
      errors.push("Nama aplikasi wajib diisi");
      continue;
    }
    patch[field] = cleaned;
  }
  if (Object.prototype.hasOwnProperty.call(body, "app_background_color")) {
    const raw = cleanText(body.app_background_color);
    if (raw === null) {
      errors.push("Warna latar aplikasi harus berupa teks");
    } else if (raw === "") {
      patch.app_background_color = "";
    } else {
      const normalized = normalizeHexColor(raw);
      if (!normalized) errors.push("Warna latar aplikasi harus berupa kode hex, contoh: #F2F6FA");
      else patch.app_background_color = normalized;
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, "primary_color")) {
    const raw = cleanText(body.primary_color);
    if (raw === null) {
      errors.push("Warna utama harus berupa teks");
    } else if (raw === "") {
      patch.primary_color = "";
    } else {
      const normalized = normalizeHexColor(raw);
      if (!normalized) errors.push("Warna utama harus berupa kode hex, contoh: #1D4ED8");
      else patch.primary_color = normalized;
    }
  }
  return { patch, errors };
}

export function sanitizeImageMeta(input: unknown): BrandingImageMeta | null {
  if (!input || typeof input !== "object") return null;
  const m = input as Record<string, unknown>;
  const key = m.key;
  const contentType = m.content_type;
  const version = m.version;
  const sizeBytes = m.size_bytes;
  const updatedAt = m.updated_at;
  if (typeof key !== "string" || !key.startsWith("branding/") || key.length > 512) return null;
  if (typeof contentType !== "string" || !(ALLOWED_BRANDING_IMAGE_TYPES as readonly string[]).includes(contentType)) return null;
  if (typeof version !== "string" || !version || version.length > 64) return null;
  if (typeof sizeBytes !== "number" || !Number.isFinite(sizeBytes) || sizeBytes < 0) return null;
  if (typeof updatedAt !== "string" || !updatedAt) return null;
  return { key, content_type: contentType, size_bytes: sizeBytes, version, updated_at: updatedAt };
}

/** Gabungkan nilai tersimpan dengan default; nilai rusak dibuang ke default. */
export function mergeBranding(data: unknown): BrandingSettings {
  const src = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const out: BrandingSettings = { ...DEFAULT_BRANDING };
  for (const field of BRANDING_TEXT_FIELDS) {
    const cleaned = cleanText(src[field]);
    if (cleaned !== null && cleaned.length <= TEXT_LIMITS[field] && !(field === "app_name" && !cleaned)) {
      out[field] = cleaned;
    }
  }
  const rawColor = cleanText(src.app_background_color);
  if (rawColor) {
    const normalized = normalizeHexColor(rawColor);
    if (normalized) out.app_background_color = normalized;
  }
  const rawPrimary = cleanText(src.primary_color);
  if (rawPrimary) {
    const normalized = normalizeHexColor(rawPrimary);
    if (normalized) out.primary_color = normalized;
  }
  for (const field of BRANDING_IMAGE_FIELDS) {
    out[field] = sanitizeImageMeta(src[field]);
  }
  return out;
}

export function toPublicBranding(settings: BrandingSettings): PublicBrandingSettings {
  const pub = (meta: BrandingImageMeta | null): PublicBrandingImage | null =>
    meta ? { version: meta.version, content_type: meta.content_type, size_bytes: meta.size_bytes, updated_at: meta.updated_at } : null;
  return {
    company_name: settings.company_name,
    company_city: settings.company_city,
    app_name: settings.app_name,
    app_subtitle: settings.app_subtitle,
    login_title: settings.login_title,
    login_title_highlight: settings.login_title_highlight,
    login_description: settings.login_description,
    footer_text: settings.footer_text,
    app_background_color: settings.app_background_color,
    primary_color: settings.primary_color,
    logo: pub(settings.logo),
    login_background: pub(settings.login_background),
    app_background: pub(settings.app_background),
  };
}

export async function getBrandingSettings(db: D1Database): Promise<BrandingSettings> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'branding'")
    .first<{ value: string }>();
  if (!row) return structuredClone(DEFAULT_BRANDING);
  try {
    return mergeBranding(JSON.parse(row.value));
  } catch {
    return structuredClone(DEFAULT_BRANDING);
  }
}

export async function saveBrandingSettings(db: D1Database, updatedBy: string, next: BrandingSettings): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('branding', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(next), updatedBy, now).run();
}
