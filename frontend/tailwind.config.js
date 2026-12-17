/** @type {import('tailwindcss').Config} */

// Design system "modern minimalis profesional" (gaya Linear/Notion/Jira):
// latar abu sangat muda, kartu putih, radius besar, shadow tipis, warna utama
// navy + biru. Warna utama dapat diganti Admin lewat branding perusahaan
// (CSS variable --brand-* di style.css, diisi BrandingProvider). Alias nama
// lama (teal, emerald, dst.) dipertahankan agar seluruh komponen yang belum
// disentuh tahap ini tetap seirama tanpa perubahan massal.
// Skala slate & permukaan dibaca dari CSS variable (lihat style.css) agar
// mode gelap cukup mengganti variabelnya, bukan menambal tiap kelas.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;
const SLATE = {
  50: token("slate-50"), 100: token("slate-100"), 200: token("slate-200"), 300: token("slate-300"),
  400: token("slate-400"), 500: token("slate-500"), 600: token("slate-600"), 700: token("slate-700"),
  800: token("slate-800"), 900: token("slate-900"), 950: token("slate-950"),
};
// Ramp utama default: biru profesional (navy 900/950, biru 500–700).
const BRAND = {
  50: "#EFF6FF", 100: "#DBEAFE", 200: "#BFDBFE", 300: "#93C5FD", 400: "#60A5FA",
  500: "#3B82F6", 600: "#2563EB", 700: "#1D4ED8", 800: "#1E40AF", 900: "#1E3A8A", 950: "#172554",
};
const GREEN = {
  50: "#F0FDF4", 100: "#DCFCE7", 200: "#BBF7D0", 300: "#86EFAC", 400: "#4ADE80",
  500: "#22C55E", 600: "#16A34A", 700: "#15803D", 800: "#166534", 900: "#14532D", 950: "#052E16",
};
const AMBER = {
  50: "#FFFBEB", 100: "#FEF3C7", 200: "#FDE68A", 300: "#FCD34D", 400: "#FBBF24",
  500: "#F59E0B", 600: "#D97706", 700: "#B45309", 800: "#92400E", 900: "#78350F", 950: "#451A03",
};
const RED = {
  50: "#FEF2F2", 100: "#FEE2E2", 200: "#FECACA", 300: "#FCA5A5", 400: "#F87171",
  500: "#EF4444", 600: "#DC2626", 700: "#B91C1C", 800: "#991B1B", 900: "#7F1D1D", 950: "#450A0A",
};
const SKY = {
  50: "#F0F9FF", 100: "#E0F2FE", 200: "#BAE6FD", 300: "#7DD3FC", 400: "#38BDF8",
  500: "#0EA5E9", 600: "#0284C7", 700: "#0369A1", 800: "#075985", 900: "#0C4A6E", 950: "#082F49",
};
const VIOLET = {
  50: "#F5F3FF", 100: "#EDE9FE", 200: "#DDD6FE", 300: "#C4B5FD", 400: "#A78BFA",
  500: "#8B5CF6", 600: "#7C3AED", 700: "#6D28D9", 800: "#5B21B6", 900: "#4C1D95", 950: "#2E1065",
};
const CYAN = {
  50: "#ECFEFF", 100: "#CFFAFE", 200: "#A5F3FC", 300: "#67E8F9", 400: "#22D3EE",
  500: "#06B6D4", 600: "#0891B2", 700: "#0E7490", 800: "#155E75", 900: "#164E63", 950: "#083344",
};
const INDIGO = {
  50: "#EEF2FF", 100: "#E0E7FF", 200: "#C7D2FE", 300: "#A5B4FC", 400: "#818CF8",
  500: "#6366F1", 600: "#4F46E5", 700: "#4338CA", 800: "#3730A3", 900: "#312E81", 950: "#1E1B4B",
};

export default {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        app: token("app"),
        surface: token("surface"),
        raised: token("raised"),
        deep: token("deep"),
        ink: "#052e2b",
        // Warna utama runtime dari branding Admin (default navy/biru di CSS).
        brand: {
          soft: "var(--brand-soft)",
          DEFAULT: "var(--brand)",
          strong: "var(--brand-strong)",
          ink: "var(--brand-ink)",
        },
        slate: SLATE,
        teal: BRAND,
        emerald: GREEN,
        amber: AMBER,
        red: RED,
        rose: RED,
        blue: SKY,
        sky: SKY,
        cyan: CYAN,
        violet: VIOLET,
        purple: VIOLET,
        indigo: INDIGO,
      },
      fontFamily: {
        sans: ["Inter Variable", "Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
        xs: ["0.75rem", { lineHeight: "1.125rem" }],
        sm: ["0.8125rem", { lineHeight: "1.25rem" }],
        base: ["0.875rem", { lineHeight: "1.3125rem" }],
        lg: ["1rem", { lineHeight: "1.4rem" }],
        xl: ["1.125rem", { lineHeight: "1.5rem" }],
        "2xl": ["1.375rem", { lineHeight: "1.75rem" }],
        "3xl": ["1.75rem", { lineHeight: "2.1rem" }],
        "4xl": ["2.25rem", { lineHeight: "2.5rem" }],
        "5xl": ["2.75rem", { lineHeight: "2.9rem" }],
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
        "3xl": "1.5rem",
      },
      boxShadow: {
        // Shadow sangat tipis khas Linear/Notion, bukan bayangan kartu berat.
        panel: "0 1px 2px rgba(15, 23, 42, 0.04), 0 1px 3px rgba(15, 23, 42, 0.03)",
        card: "0 1px 2px rgba(15, 23, 42, 0.04), 0 8px 24px -16px rgba(15, 23, 42, 0.18)",
        pop: "0 24px 48px -24px rgba(15, 23, 42, 0.28), 0 8px 20px -12px rgba(15, 23, 42, 0.16)",
        glow: "0 6px 18px -8px var(--brand-shadow, rgba(37, 99, 235, 0.5))",
        unread: "inset 2px 0 0 var(--brand)",
        inner: "inset 0 1px 2px rgba(15, 23, 42, 0.04)",
      },
      transitionTimingFunction: {
        out: "cubic-bezier(0.16, 1, 0.3, 1)",
      },
    },
  },
  plugins: [],
};
