/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Token permukaan aplikasi — satu sumber warna, hindari hex arbitrer baru.
        app: "#0A111E",
        surface: "#0E1A2B",
        raised: "#13263F",
        deep: "#060C16",
        ink: "#052e2b",
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
      },
      boxShadow: {
        panel: "0 1px 2px rgba(2, 6, 17, 0.35)",
        pop: "0 16px 40px rgba(2, 6, 17, 0.55)",
      },
    },
  },
  plugins: [],
};
