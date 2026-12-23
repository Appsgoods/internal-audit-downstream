import { Hono } from "hono";
import type { Context, Next } from "hono";
import type { Env } from "../middleware/auth";
import { auth } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import {
  ALLOWED_BRANDING_IMAGE_TYPES,
  getBrandingSettings,
  sanitizeBrandingPatch,
  saveBrandingSettings,
  toPublicBranding,
  type BrandingImageField,
  type BrandingSettings,
} from "../lib/branding";
import { getSafeUploadExtension, validateUploadFileName, validateUploadSignature } from "../lib/validation";
import { getDemoMode } from "../lib/demo";
import { CACHE_KEYS, cacheDelete, cacheGetJson, cachePutJson } from "../lib/cache";

const app = new Hono<Env>();

type ImageKind = {
  field: BrandingImageField;
  prefix: string;
  label: string;
  maxBytes: number;
  auditUpload: string;
  auditRemove: string;
};

const IMAGE_KINDS: Record<string, ImageKind> = {
  logo: {
    field: "logo",
    prefix: "logo",
    label: "Logo",
    maxBytes: 2 * 1024 * 1024,
    auditUpload: "BRANDING_LOGO_UPDATED",
    auditRemove: "BRANDING_LOGO_REMOVED",
  },
  background: {
    field: "login_background",
    prefix: "login-bg",
    label: "Gambar latar login",
    maxBytes: 5 * 1024 * 1024,
    auditUpload: "BRANDING_LOGIN_BACKGROUND_UPDATED",
    auditRemove: "BRANDING_LOGIN_BACKGROUND_REMOVED",
  },
  "app-background": {
    field: "app_background",
    prefix: "app-bg",
    label: "Gambar latar aplikasi",
    maxBytes: 5 * 1024 * 1024,
    auditUpload: "BRANDING_APP_BACKGROUND_UPDATED",
    auditRemove: "BRANDING_APP_BACKGROUND_REMOVED",
  },
};

const TEXT_FIELD_LABELS: Record<string, string> = {
  company_name: "nama perusahaan",
  company_city: "kota perusahaan",
  app_name: "nama aplikasi",
  app_subtitle: "sub-judul aplikasi",
  login_title: "judul login",
  login_title_highlight: "sorotan judul login",
  login_description: "deskripsi login",
  footer_text: "teks footer",
  app_background_color: "warna latar aplikasi",
  primary_color: "warna utama",
};

async function requireAdmin(c: Context<Env>, next: Next) {
  const user = c.get("user");
  if (!user || user.role !== "Admin") {
    return c.json({ message: "Hanya Super Admin yang dapat mengubah branding aplikasi" }, 403);
  }
  await next();
}

async function audit(c: Context<Env>, action: string, details: string) {
  try {
    await writeLog(c.env.DB, c.get("user"), action, details);
  } catch (error) {
    console.error("Audit log branding failed:", error);
  }
}

// Baca branding bersifat publik: halaman login & reset password membutuhkannya
// sebelum pengguna masuk. Hanya teks + metadata gambar (tanpa kunci R2).
async function readBranding(c: Context<Env>) {
  // Branding dibaca setiap halaman (dan polling 30 detik): cache 60 detik,
  // diinvalidasi setiap kali Admin mengubah branding/demo.
  const cached = await cacheGetJson<{ data: unknown }>(c, CACHE_KEYS.branding);
  if (cached) return c.json(cached);
  const [branding, demo] = await Promise.all([getBrandingSettings(c.env.DB), getDemoMode(c.env.DB)]);
  const payload = { data: { ...toPublicBranding(branding), demo_active: demo.active } };
  await cachePutJson(c, CACHE_KEYS.branding, payload, 60);
  return c.json(payload);
}
app.get("/", readBranding);
app.get("", readBranding);

async function serveImage(c: Context<Env>, field: BrandingImageField) {
  const settings = await getBrandingSettings(c.env.DB);
  const meta = settings[field];
  if (!meta) return c.json({ message: "Gambar branding tidak diatur" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(meta.key);
  if (!object) return c.json({ message: "Berkas branding tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": meta.content_type,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      // URL memakai query ?v=<version> yang selalu baru setiap unggahan,
      // jadi respons publik ini aman disimpan lama oleh peramban/CDN.
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: `"${meta.version}"`,
    },
  });
}

app.get("/logo", (c) => serveImage(c, "logo"));
app.get("/background", (c) => serveImage(c, "login_background"));
app.get("/app-background", (c) => serveImage(c, "app_background"));

// --- Config, icon PWA, dan manifest publik (tanpa Bearer token) ---
// Semua URL memakai origin Worker ini; manifest diproksi same-origin oleh
// _worker.js di Pages sehingga start_url tetap milik aplikasi frontend.
function brandingVersion(settings: BrandingSettings): string {
  return settings.logo?.version ?? "default";
}

const PWA_ICON_PATHS = ["icon-32.png", "icon-180.png", "icon-192.png", "icon-512.png", "icon-512-maskable.png"] as const;

async function servePwaIcon(c: Context<Env>) {
  const settings = await getBrandingSettings(c.env.DB);
  const meta = settings.logo;
  if (!meta) return c.json({ message: "Belum ada logo kustom" }, 404);
  const object = await c.env.EVIDENCE_BUCKET.get(meta.key);
  if (!object) return c.json({ message: "Berkas logo tidak ditemukan" }, 404);
  return new Response(object.body, {
    headers: {
      "Content-Type": meta.content_type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
for (const iconPath of PWA_ICON_PATHS) app.get(`/${iconPath}`, servePwaIcon);

app.get("/config", async (c) => {
  const settings = await getBrandingSettings(c.env.DB);
  const origin = new URL(c.req.url).origin;
  const version = brandingVersion(settings);
  const q = `?v=${encodeURIComponent(version)}`;
  return c.json({
    version,
    name: settings.app_name,
    logoUrl: `${origin}/api/branding/logo${q}`,
    icon32: `${origin}/api/branding/icon-32.png${q}`,
    icon180: `${origin}/api/branding/icon-180.png${q}`,
    icon192: `${origin}/api/branding/icon-192.png${q}`,
    icon512: `${origin}/api/branding/icon-512.png${q}`,
    iconMaskable512: `${origin}/api/branding/icon-512-maskable.png${q}`,
    themeColor: settings.app_background_color || "#EAEFF1",
  }, 200, { "Cache-Control": "public, max-age=60", "Access-Control-Allow-Origin": "*" });
});

app.get("/manifest", async (c) => {
  const settings = await getBrandingSettings(c.env.DB);
  const origin = new URL(c.req.url).origin;
  const version = brandingVersion(settings);
  const q = `?v=${encodeURIComponent(version)}`;
  const type = settings.logo?.content_type ?? "image/png";
  const manifest = {
    name: settings.app_name,
    short_name: settings.app_name.slice(0, 30),
    description: `${settings.app_name}${settings.company_name ? ` — ${settings.company_name}` : ""}: aplikasi audit internal.`,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: settings.app_background_color || "#EAEFF1",
    theme_color: settings.app_background_color || "#EAEFF1",
    // Tanpa logo kustom, jangan tunjuk ikon yang tidak ada (UI memakai ikon sistem).
    icons: settings.logo
      ? [
          { src: `${origin}/api/branding/icon-192.png${q}`, sizes: "192x192", type, purpose: "any" },
          { src: `${origin}/api/branding/icon-512.png${q}`, sizes: "512x512", type, purpose: "any" },
          { src: `${origin}/api/branding/icon-512-maskable.png${q}`, sizes: "512x512", type, purpose: "maskable" },
        ]
      : [],
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
});

// Ubah teks/warna branding (khusus Super Admin).
app.put("/", auth, requireAdmin, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const { patch, errors } = sanitizeBrandingPatch(body);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);
  if (!Object.keys(patch).length) return c.json({ message: "Tidak ada branding valid untuk disimpan" }, 400);

  const current = await getBrandingSettings(c.env.DB);
  const next: BrandingSettings = { ...current, ...patch };
  await saveBrandingSettings(c.env.DB, user.id, next);
  await cacheDelete(c, CACHE_KEYS.branding);
  const changed = Object.keys(patch).map((key) => TEXT_FIELD_LABELS[key] || key).join(", ");
  await audit(c, "BRANDING_UPDATED", `Super Admin mengubah branding aplikasi (${changed})`);
  return c.json({ data: toPublicBranding(next), message: "Branding berhasil disimpan untuk semua pengguna" });
});

async function uploadImage(c: Context<Env>, kind: ImageKind) {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: `Berkas ${kind.label.toLowerCase()} wajib diisi` }, 400);
  if (!(ALLOWED_BRANDING_IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return c.json({ message: `${kind.label} hanya menerima gambar PNG, JPG, atau WebP` }, 400);
  }
  if (!file.size || file.size > kind.maxBytes) {
    return c.json({ message: `Ukuran ${kind.label.toLowerCase()} maksimal ${Math.round(kind.maxBytes / (1024 * 1024))}MB` }, 400);
  }
  const nameError = validateUploadFileName(file.name, file.type);
  if (nameError) return c.json({ message: nameError }, 400);
  const signatureError = await validateUploadSignature(file, file.type);
  if (signatureError) return c.json({ message: `${kind.label}: ${signatureError}` }, 400);

  const ext = getSafeUploadExtension(file.type, file.name);
  const r2Key = `branding/${kind.prefix}-${crypto.randomUUID()}.${ext}`;
  await c.env.EVIDENCE_BUCKET.put(r2Key, file.stream(), { httpMetadata: { contentType: file.type } });

  const current = await getBrandingSettings(c.env.DB);
  const next: BrandingSettings = {
    ...current,
    [kind.field]: {
      key: r2Key,
      content_type: file.type,
      size_bytes: file.size,
      version: crypto.randomUUID(),
      updated_at: new Date().toISOString(),
    },
  };
  try {
    await saveBrandingSettings(c.env.DB, user.id, next);
    await cacheDelete(c, CACHE_KEYS.branding);
  } catch (error) {
    await c.env.EVIDENCE_BUCKET.delete(r2Key).catch(() => undefined);
    throw error;
  }
  const oldKey = current[kind.field]?.key;
  if (oldKey && oldKey !== r2Key) {
    await c.env.EVIDENCE_BUCKET.delete(oldKey).catch((error) => console.error("Old branding object delete failed:", oldKey, error));
  }
  await audit(c, kind.auditUpload, `Super Admin mengganti ${formatLabel(kind.label)} (${file.type}, ${file.size} byte)`);
  return c.json({ data: toPublicBranding(next), message: `${kind.label} berhasil disimpan untuk semua pengguna` }, 201);
}

function formatLabel(label: string) {
  return label.charAt(0).toLowerCase() + label.slice(1);
}

async function removeImage(c: Context<Env>, kind: ImageKind) {
  const user = c.get("user");
  const current = await getBrandingSettings(c.env.DB);
  const existing = current[kind.field];
  if (!existing) {
    return c.json({ data: toPublicBranding(current), message: `${kind.label} bawaan sudah dipakai` });
  }
  const next: BrandingSettings = { ...current, [kind.field]: null };
  await saveBrandingSettings(c.env.DB, user.id, next);
  await cacheDelete(c, CACHE_KEYS.branding);
  await c.env.EVIDENCE_BUCKET.delete(existing.key).catch((error) => console.error("Branding object delete failed:", existing.key, error));
  await audit(c, kind.auditRemove, `Super Admin menghapus ${formatLabel(kind.label)} kustom (kembali ke bawaan)`);
  return c.json({ data: toPublicBranding(next), message: `${kind.label} dihapus; tampilan bawaan dipakai kembali` });
}

for (const [slug, kind] of Object.entries(IMAGE_KINDS)) {
  app.post(`/${slug}`, auth, requireAdmin, (c) => uploadImage(c, kind));
  app.delete(`/${slug}`, auth, requireAdmin, (c) => removeImage(c, kind));
}

export default app;
