import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import colors, { Appearance, DEFAULT_THEME, THEMES, ThemeId } from '@/constants/colors';

const STORAGE_KEY = 'wakeword.theme.v1';

type ThemeSettings = {
  themeId: ThemeId;
  appearance: Appearance;
  setThemeId: (id: ThemeId) => void;
  setAppearance: (appearance: Appearance) => void;
};

const ThemeContext = createContext<ThemeSettings>({
  themeId: DEFAULT_THEME,
  appearance: 'auto',
  setThemeId: () => undefined,
  setAppearance: () => undefined,
});

/** Remembers the chosen colour theme and light/dark preference on this device. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeId, setThemeIdState] = useState<ThemeId>(DEFAULT_THEME);
  const [appearance, setAppearanceState] = useState<Appearance>('auto');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<{ themeId: ThemeId; appearance: Appearance }>;
        if (saved.themeId && saved.themeId in THEMES) setThemeIdState(saved.themeId);
        if (saved.appearance === 'auto' || saved.appearance === 'light' || saved.appearance === 'dark') setAppearanceState(saved.appearance);
      })
      .catch(() => undefined);
  }, []);

  const save = useCallback((next: { themeId: ThemeId; appearance: Appearance }) => {
    void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
  }, []);

  const value = useMemo<ThemeSettings>(() => ({
    themeId,
    appearance,
    setThemeId: (id) => { setThemeIdState(id); save({ themeId: id, appearance }); },
    setAppearance: (next) => { setAppearanceState(next); save({ themeId, appearance: next }); },
  }), [themeId, appearance, save]);

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export function useThemeSettings() {
  return useContext(ThemeContext);
}

/**
 * Returns the design tokens for the chosen theme and light/dark mode.
 * "Auto" follows the phone's appearance setting.
 */
export function useColors() {
  const scheme = useColorScheme();
  const { themeId, appearance } = useContext(ThemeContext);
  const dark = appearance === 'dark' || (appearance === 'auto' && scheme === 'dark');
  const theme = THEMES[themeId] ?? THEMES[DEFAULT_THEME];
  const palette = dark ? theme.dark : theme.light;
  // The ring screen is always dark, so it uses the theme's bright (dark-mode) accent in every mode.
  return {
    ...palette,
    ringAccent: theme.dark.primary,
    ringAccentForeground: theme.dark.primaryForeground,
    isDark: dark,
    radius: colors.radius,
  };
}
