/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Token permukaan aplikasi (tema terang profesional) — satu sumber warna,
        // hindari hex arbitrer baru. `deep` tetap navy gelap untuk overlay foto login.
        app: "#F2F6FA",
        surface: "#FFFFFF",
        raised: "#F8FAFC",
        deep: "#0B1B2E",
        ink: "#052e2b",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
      },
      boxShadow: {
        panel: "0 1px 2px rgba(15, 23, 42, 0.06), 0 1px 3px rgba(15, 23, 42, 0.05)",
        pop: "0 20px 45px rgba(15, 23, 42, 0.18)",
      },
    },
  },
  plugins: [],
};
