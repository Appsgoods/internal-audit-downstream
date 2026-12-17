import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type Density = "comfortable" | "compact";

const THEME_KEY = "ia_ds_theme";
const DENSITY_KEY = "ia_ds_density";

type ThemeContextValue = {
  mode: ThemeMode;
  resolved: "light" | "dark";
  density: Density;
  setMode: (mode: ThemeMode) => void;
  setDensity: (density: Density) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function systemPrefersDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch { /* abaikan */ }
  return "system";
}

function readDensity(): Density {
  try {
    return localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

/**
 * Preferensi tampilan pengguna: tema (terang/gelap/mengikuti sistem) dan
 * kepadatan (nyaman/padat). Diterapkan sebagai data-theme/data-density di
 * <html> sehingga seluruh design token CSS ikut berganti tanpa mengubah
 * komponen satu per satu. Tersimpan di perangkat (localStorage).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(readMode);
  const [density, setDensityState] = useState<Density>(readDensity);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const resolved: "light" | "dark" = mode === "system" ? (systemDark ? "dark" : "light") : mode;

  useEffect(() => {
    document.documentElement.dataset.theme = resolved;
    const color = resolved === "dark" ? "#090E1A" : "#EAEFF1";
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", color);
    });
  }, [resolved]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
  }, [density]);

  function setMode(next: ThemeMode) {
    setModeState(next);
    try { localStorage.setItem(THEME_KEY, next); } catch { /* abaikan */ }
  }

  function setDensity(next: Density) {
    setDensityState(next);
    try { localStorage.setItem(DENSITY_KEY, next); } catch { /* abaikan */ }
  }

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, resolved, density, setMode, setDensity }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, resolved, density]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme harus dipakai di dalam ThemeProvider");
  return ctx;
}
