import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";

// Preferensi UI per pengguna: dibaca sekali saat mount, disimpan ke D1
// (user_preferences) dan dipakai untuk toggle seksi/accordion/filter.

export type UserPreferences = {
  hidden_sections: string[];
  hidden_columns: string[];
  compact_mode: boolean;
  collapsed_sidebar: boolean;
  default_view_findings: string | null;
  show_advanced_filters: boolean;
  sidebar_accordion_state: Record<string, boolean>;
};

export const USER_PREFERENCE_DEFAULTS: UserPreferences = {
  hidden_sections: [],
  hidden_columns: [],
  compact_mode: false,
  collapsed_sidebar: false,
  default_view_findings: null,
  show_advanced_filters: false,
  sidebar_accordion_state: {},
};

type PreferencesContextValue = {
  preferences: UserPreferences;
  loaded: boolean;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
};

const PreferencesContext = createContext<PreferencesContextValue>({
  preferences: USER_PREFERENCE_DEFAULTS,
  loaded: false,
  updatePreferences: async () => undefined,
});

export function UserPreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<UserPreferences>(USER_PREFERENCE_DEFAULTS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api<{ data: UserPreferences }>("/api/preferences")
      .then((res) => setPreferences({ ...USER_PREFERENCE_DEFAULTS, ...(res.data ?? {}) }))
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    setPreferences((current) => ({ ...current, ...patch }));
    const res = await api<{ data: UserPreferences }>("/api/preferences", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
    if (res.data) setPreferences({ ...USER_PREFERENCE_DEFAULTS, ...res.data });
  }, []);

  const value = useMemo(
    () => ({ preferences, loaded, updatePreferences }),
    [preferences, loaded, updatePreferences]
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useUserPreferences(): PreferencesContextValue {
  return useContext(PreferencesContext);
}
