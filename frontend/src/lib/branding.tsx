import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, apiPublicUrl, apiUpload } from "./api";

export type BrandingImage = {
  version: string;
  content_type: string;
  size_bytes: number;
  updated_at: string;
};

export type BrandingSettings = {
  company_name: string;
  company_city: string;
  app_name: string;
  app_subtitle: string;
  login_title: string;
  login_title_highlight: string;
  login_description: string;
  footer_text: string;
  app_background_color: string;
  /** Warna utama (opsional). Bila kosong, design system memakai navy + biru. */
  primary_color?: string;
  demo_active: boolean;
  logo: BrandingImage | null;
  login_background: BrandingImage | null;
  app_background: BrandingImage | null;
};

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
  demo_active: false,
  logo: null,
  login_background: null,
  app_background: null,
};

export const DEFAULT_LOGO_URL = "/assets/logo.png";
export const DEFAULT_LOGIN_BACKGROUND_URL = "/assets/bg-factory.jpg";

type BrandingTextPatch = Partial<
  Pick<BrandingSettings, "company_name" | "company_city" | "app_name" | "app_subtitle" | "login_title" | "login_title_highlight" | "login_description" | "footer_text" | "app_background_color" | "primary_color">
>;

type BrandingContextValue = {
  branding: BrandingSettings;
  /** True setelah percobaan muat pertama selesai (berhasil atau gagal). */
  loaded: boolean;
  logoUrl: string;
  hasCustomLogo: boolean;
  loginBackgroundUrl: string;
  hasCustomLoginBackground: boolean;
  appBackgroundUrl: string | null;
  hasCustomAppBackground: boolean;
  /** Inisial dari nama aplikasi untuk kotak logo cadangan, mis. "IA-DS" -> "IA". */
  initials: string;
  reloadBranding: () => Promise<void>;
  updateBranding: (patch: BrandingTextPatch) => Promise<BrandingSettings>;
  uploadLogo: (file: File) => Promise<BrandingSettings>;
  removeLogo: () => Promise<BrandingSettings>;
  uploadLoginBackground: (file: File) => Promise<BrandingSettings>;
  removeLoginBackground: () => Promise<BrandingSettings>;
  uploadAppBackground: (file: File) => Promise<BrandingSettings>;
  removeAppBackground: () => Promise<BrandingSettings>;
};

const BrandingContext = createContext<BrandingContextValue | null>(null);

function mergeBranding(data: Partial<BrandingSettings> | undefined): BrandingSettings {
  if (!data) return DEFAULT_BRANDING;
  return {
    company_name: typeof data.company_name === "string" ? data.company_name : DEFAULT_BRANDING.company_name,
    company_city: typeof data.company_city === "string" ? data.company_city : "",
    app_name: typeof data.app_name === "string" && data.app_name ? data.app_name : DEFAULT_BRANDING.app_name,
    app_subtitle: typeof data.app_subtitle === "string" ? data.app_subtitle : DEFAULT_BRANDING.app_subtitle,
    login_title: typeof data.login_title === "string" ? data.login_title : DEFAULT_BRANDING.login_title,
    login_title_highlight: typeof data.login_title_highlight === "string" ? data.login_title_highlight : DEFAULT_BRANDING.login_title_highlight,
    login_description: typeof data.login_description === "string" ? data.login_description : DEFAULT_BRANDING.login_description,
    footer_text: typeof data.footer_text === "string" ? data.footer_text : DEFAULT_BRANDING.footer_text,
    app_background_color: typeof data.app_background_color === "string" ? data.app_background_color : DEFAULT_BRANDING.app_background_color,
    primary_color: typeof data.primary_color === "string" ? data.primary_color : "",
    demo_active: data.demo_active === true,
    logo: data.logo ?? null,
    login_background: data.login_background ?? null,
    app_background: data.app_background ?? null,
  };
}

function imageUrl(path: string, image: BrandingImage | null): string {
  if (!image) return path;
  return apiPublicUrl(`${path}?v=${encodeURIComponent(image.version)}`);
}

/**
 * Branding global (white-label) yang ditetapkan Super Admin di server dan
 * diikuti semua pengguna — termasuk halaman login sebelum pengguna masuk,
 * sebab endpoint bacanya publik. Dimuat ulang berkala (30 detik) dan setiap
 * tab kembali fokus agar perubahan Admin langsung tampil tanpa login ulang.
 */
const REFRESH_INTERVAL_MS = 30000;

export function BrandingProvider({ children }: { children: ReactNode }) {
  const [branding, setBranding] = useState<BrandingSettings>(DEFAULT_BRANDING);
  const [loaded, setLoaded] = useState(false);
  const activeRef = useRef(true);

  const reloadBranding = useCallback(async () => {
    try {
      const res = await api<{ data: BrandingSettings }>("/api/branding");
      if (activeRef.current && res.data) setBranding(mergeBranding(res.data));
    } catch {
      /* gagal muat -> pertahankan branding terakhir / bawaan */
    } finally {
      if (activeRef.current) setLoaded(true);
    }
  }, []);

  useEffect(() => {
    activeRef.current = true;
    void reloadBranding();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void reloadBranding();
    }, REFRESH_INTERVAL_MS);
    const onFocus = () => { void reloadBranding(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void reloadBranding();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      activeRef.current = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [reloadBranding]);

  const value = useMemo<BrandingContextValue>(() => {
    const logoUrl = branding.logo ? imageUrl("/api/branding/logo", branding.logo) : DEFAULT_LOGO_URL;
    async function apply(res: { data?: BrandingSettings }) {
      const next = mergeBranding(res.data);
      setBranding(next);
      return next;
    }
    async function uploadFile(path: string, file: File) {
      const form = new FormData();
      form.append("file", file);
      return apply(await apiUpload<{ data: BrandingSettings }>(path, form));
    }
    return {
      branding,
      loaded,
      logoUrl,
      hasCustomLogo: branding.logo !== null,
      loginBackgroundUrl: branding.login_background ? imageUrl("/api/branding/background", branding.login_background) : DEFAULT_LOGIN_BACKGROUND_URL,
      hasCustomLoginBackground: branding.login_background !== null,
      appBackgroundUrl: branding.app_background ? imageUrl("/api/branding/app-background", branding.app_background) : null,
      hasCustomAppBackground: branding.app_background !== null,
      initials: branding.app_name.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "IA",
      reloadBranding,
      updateBranding: async (patch) => apply(await api<{ data: BrandingSettings }>("/api/branding", { method: "PUT", body: JSON.stringify(patch) })),
      uploadLogo: (file) => uploadFile("/api/branding/logo", file),
      removeLogo: async () => apply(await api<{ data: BrandingSettings }>("/api/branding/logo", { method: "DELETE" })),
      uploadLoginBackground: (file) => uploadFile("/api/branding/background", file),
      removeLoginBackground: async () => apply(await api<{ data: BrandingSettings }>("/api/branding/background", { method: "DELETE" })),
      uploadAppBackground: (file) => uploadFile("/api/branding/app-background", file),
      removeAppBackground: async () => apply(await api<{ data: BrandingSettings }>("/api/branding/app-background", { method: "DELETE" })),
    };
  }, [branding, loaded, reloadBranding]);

  // Manifest PWA & meta SEO ikut branding (tanpa rebuild): nama, ikon logo,
  // dan warna tema diganti saat runtime lewat blob manifest.
  useEffect(() => {
    const description = `${branding.app_name}${branding.company_name ? ` — ${branding.company_name}` : ""}: aplikasi audit untuk perencanaan, penugasan, temuan, tindak lanjut, dan pelaporan audit.`;
    const themeColor = branding.app_background_color || "#EAEFF1";
    const setMeta = (selector: string, attr: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute(attr, content);
    };
    setMeta('meta[name="description"]', "content", description);
    setMeta('meta[property="og:title"]', "content", `${branding.app_name} | ${branding.company_name || branding.app_subtitle}`);
    setMeta('meta[property="og:description"]', "content", description);
    setMeta('meta[name="theme-color"]', "content", themeColor);

    const manifest = {
      name: `${branding.app_name}${branding.company_name ? ` — ${branding.company_name}` : ""}`,
      short_name: branding.app_name.slice(0, 30),
      description,
      start_url: "/",
      scope: "/",
      display: "standalone",
      background_color: themeColor,
      theme_color: themeColor,
      icons: branding.logo
        ? [{ src: new URL(value.logoUrl, window.location.origin).href, sizes: "any", type: branding.logo.content_type, purpose: "any" }]
        : [
            { src: new URL("/assets/icon-192.png", window.location.origin).href, sizes: "192x192", type: "image/png", purpose: "any" },
            { src: new URL("/assets/icon-512.png", window.location.origin).href, sizes: "512x512", type: "image/png", purpose: "any" },
          ],
    };
    const blob = new Blob([JSON.stringify(manifest)], { type: "application/manifest+json" });
    const url = URL.createObjectURL(blob);
    const link = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (link) link.href = url;
    return () => {
      URL.revokeObjectURL(url);
      if (link) link.href = "/manifest.webmanifest";
    };
  }, [branding.app_name, branding.company_name, branding.app_subtitle, branding.app_background_color, branding.logo, value.logoUrl]);

  // Warna utama design system dari branding Admin (opsional). Bila diisi,
  // seluruh komponen yang memakai token --brand-* ikut berubah tanpa kode.
  useEffect(() => {
    const root = document.documentElement;
    const hex = (branding.primary_color || "").trim();
    const valid = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "";
    if (!valid) {
      for (const name of ["--brand", "--brand-strong", "--brand-soft", "--brand-ink", "--brand-shadow"]) {
        root.style.removeProperty(name);
      }
      return;
    }
    const toRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const toHex = (rgb: number[]) => `#${rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
    const [r, g, b] = toRgb(valid);
    const shade = (factor: number) => toHex([r * factor, g * factor, b * factor]);
    const mixWhite = (amount: number) => toHex([r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount]);
    root.style.setProperty("--brand", valid);
    root.style.setProperty("--brand-strong", shade(0.78));
    root.style.setProperty("--brand-soft", mixWhite(0.92));
    root.style.setProperty("--brand-ink", shade(0.55));
    root.style.setProperty("--brand-shadow", `rgba(${r}, ${g}, ${b}, 0.32)`);
  }, [branding.primary_color]);

  // Judul tab & favicon mengikuti branding perusahaan.
  useEffect(() => {
    document.title = branding.company_name.trim()
      ? `${branding.app_name} | ${branding.company_name}`
      : branding.app_name;
    const iconUrl = branding.logo ? value.logoUrl : DEFAULT_LOGO_URL;
    document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((link) => {
      link.href = iconUrl;
    });
  }, [branding.app_name, branding.company_name, branding.logo, value.logoUrl]);

  return <BrandingContext.Provider value={value}>{children}</BrandingContext.Provider>;
}

export function useBranding(): BrandingContextValue {
  const ctx = useContext(BrandingContext);
  if (!ctx) throw new Error("useBranding harus dipakai di dalam BrandingProvider");
  return ctx;
}
