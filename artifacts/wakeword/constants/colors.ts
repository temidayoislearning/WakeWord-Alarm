/**
 * Semantic design tokens for the mobile app.
 *
 * These tokens mirror the naming conventions used in web artifacts (index.css)
 * so that multi-artifact projects share a cohesive visual identity.
 *
 * Replace the placeholder values below with values that match the project's
 * brand. If a sibling web artifact exists, read its index.css and convert the
 * HSL values to hex so both artifacts use the same palette.
 *
 * To add dark mode, add a `dark` key with the same token names.
 * The useColors() hook will automatically pick it up.
 */

const colors = {
  light: {
    text: '#211B32',
    tint: '#6C3FCB',
    background: '#F8F6FD',
    foreground: '#211B32',
    card: '#FFFFFF',
    cardForeground: '#211B32',
    primary: '#6C3FCB',
    primaryForeground: '#FFFFFF',
    secondary: '#F0EDF8',
    secondaryForeground: '#302840',
    muted: '#F0EDF8',
    mutedForeground: '#716A7D',
    accent: '#EDE5FF',
    accentForeground: '#50259F',
    destructive: '#BC443A',
    destructiveForeground: '#FFFFFF',
    border: '#E3DEF0',
    input: '#E3DEF0',
    success: '#2C936F',
    clockFace: '#282047',
    clockText: '#FFFFFF',
    clockMuted: '#C9C0E4',
    clockIconBg: '#453668',
    ringBackground: '#18132D',
    ringSurface: '#30274C',
    ringText: '#FFFFFF',
    ringMuted: '#C9C0E4',
    ringOutline: '#594B78',
  },
  dark: {
    text: '#FAF7FF',
    tint: '#C8B4FF',
    background: '#151127',
    foreground: '#FAF7FF',
    card: '#241C3B',
    cardForeground: '#FAF7FF',
    primary: '#C8B4FF',
    primaryForeground: '#211538',
    secondary: '#2F2649',
    secondaryForeground: '#F2ECFF',
    muted: '#2F2649',
    mutedForeground: '#BDB3CF',
    accent: '#3D2F62',
    accentForeground: '#E9DCFF',
    destructive: '#F07064',
    destructiveForeground: '#211538',
    border: '#483B62',
    input: '#483B62',
    success: '#80DEBA',
    clockFace: '#282047',
    clockText: '#FFFFFF',
    clockMuted: '#C9C0E4',
    clockIconBg: '#453668',
    ringBackground: '#151127',
    ringSurface: '#30274C',
    ringText: '#FFFFFF',
    ringMuted: '#C9C0E4',
    ringOutline: '#594B78',
  },
  radius: 8,
};

export default colors;

export type Palette = typeof colors.light;
export type ThemeId = 'ocean' | 'lavender' | 'sunrise' | 'forest';
/** Until someone picks another. app.json (startup screen, notifications) and scripts/ring_check.py (finds Stop by its colour) use its colours too. */
export const DEFAULT_THEME: ThemeId = 'ocean';
export type Appearance = 'auto' | 'light' | 'dark';

function tone(base: Palette, t: {
  primary: string; primaryForeground: string; background: string; card: string; foreground: string;
  mutedForeground: string; secondary: string; secondaryForeground: string; accent: string; accentForeground: string;
  border: string; clockFace: string; clockMuted: string; clockIconBg: string;
  ringBackground: string; ringSurface: string; ringOutline: string;
}): Palette {
  return {
    ...base,
    ...t,
    text: t.foreground,
    tint: t.primary,
    cardForeground: t.foreground,
    muted: t.secondary,
    input: t.border,
    clockText: '#FFFFFF',
    ringText: '#FFFFFF',
    ringMuted: t.clockMuted,
  };
}

/**
 * Colour themes, in the order the settings show them. Ocean is what a new user sees; Lavender is the original WakeWord purple.
 * Every text/background pair was checked for WCAG AA contrast (4.5:1) in light and dark.
 */
export const THEMES: Record<ThemeId, { label: string; swatch: string; light: Palette; dark: Palette }> = {
  ocean: {
    label: 'Ocean', swatch: '#1B8AAD',
    light: tone(colors.light, {
      primary: '#0E6A87', primaryForeground: '#FFFFFF', background: '#F4F9FB', card: '#FFFFFF', foreground: '#122630',
      mutedForeground: '#5F6F77', secondary: '#E7F2F6', secondaryForeground: '#1E3640', accent: '#DDF1F7', accentForeground: '#0A4E64',
      border: '#D4E6EC', clockFace: '#0E2A3A', clockMuted: '#B6D9E6', clockIconBg: '#1F4459',
      ringBackground: '#08202C', ringSurface: '#183747', ringOutline: '#2F5468',
    }),
    dark: tone(colors.dark, {
      primary: '#7FD2EA', primaryForeground: '#062430', background: '#0B1820', card: '#13252F', foreground: '#EEF9FC',
      mutedForeground: '#AFC4CC', secondary: '#1A3340', secondaryForeground: '#E2F5FB', accent: '#1D3F4F', accentForeground: '#CFF1FA',
      border: '#2B4A59', clockFace: '#0E2A3A', clockMuted: '#B6D9E6', clockIconBg: '#1F4459',
      ringBackground: '#0B1820', ringSurface: '#183747', ringOutline: '#2F5468',
    }),
  },
  lavender: { label: 'Lavender', swatch: '#6C3FCB', light: colors.light, dark: colors.dark },
  sunrise: {
    label: 'Sunrise', swatch: '#E0703A',
    light: tone(colors.light, {
      primary: '#B4410F', primaryForeground: '#FFFFFF', background: '#FFF8F3', card: '#FFFFFF', foreground: '#2B1A14',
      mutedForeground: '#76675F', secondary: '#FBEFE6', secondaryForeground: '#3D2A22', accent: '#FFEBDC', accentForeground: '#8A3009',
      border: '#F1DED1', clockFace: '#3A1E24', clockMuted: '#F1C7B6', clockIconBg: '#5A3340',
      ringBackground: '#22121A', ringSurface: '#3F2630', ringOutline: '#6A4552',
    }),
    dark: tone(colors.dark, {
      primary: '#FFB48A', primaryForeground: '#3A1406', background: '#1B1113', card: '#2A1B1E', foreground: '#FFF4EE',
      mutedForeground: '#CDB9B0', secondary: '#382529', secondaryForeground: '#FCE9DF', accent: '#4A2B27', accentForeground: '#FFD8C4',
      border: '#55393A', clockFace: '#3A1E24', clockMuted: '#F1C7B6', clockIconBg: '#5A3340',
      ringBackground: '#1B1113', ringSurface: '#3F2630', ringOutline: '#6A4552',
    }),
  },
  forest: {
    label: 'Forest', swatch: '#3C8F5F',
    light: tone(colors.light, {
      primary: '#2B7049', primaryForeground: '#FFFFFF', background: '#F5F9F6', card: '#FFFFFF', foreground: '#15261B',
      mutedForeground: '#5F6E64', secondary: '#E8F2EB', secondaryForeground: '#203427', accent: '#E0F2E6', accentForeground: '#1D5436',
      border: '#D5E6DA', clockFace: '#17301F', clockMuted: '#BFDCC8', clockIconBg: '#2B4A35',
      ringBackground: '#0F2216', ringSurface: '#203B2A', ringOutline: '#36573F',
    }),
    dark: tone(colors.dark, {
      primary: '#8FD8A8', primaryForeground: '#0B2414', background: '#0D1811', card: '#16261C', foreground: '#EFFAF2',
      mutedForeground: '#B2C7B9', secondary: '#1D3325', secondaryForeground: '#E4F7EA', accent: '#22402D', accentForeground: '#D3F5DE',
      border: '#30503B', clockFace: '#17301F', clockMuted: '#BFDCC8', clockIconBg: '#2B4A35',
      ringBackground: '#0D1811', ringSurface: '#203B2A', ringOutline: '#36573F',
    }),
  },
};

