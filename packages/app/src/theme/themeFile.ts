/**
 * Themes as shareable JSON files: plain data, no code, so a theme from anyone
 * is safe to install. This is the format a theme gallery would distribute.
 */
import { DEFAULT_APPEARANCE, FONTS, SURFACE_STYLES, THEMES, type Appearance } from './themes.js';

export const THEME_FILE_FORMAT = 'cube-timer-theme';

export interface ThemeFile {
  format: typeof THEME_FILE_FORMAT;
  version: 1;
  name: string;
  appearance: Appearance;
}

export const toThemeFile = (name: string, appearance: Appearance): ThemeFile => ({
  format: THEME_FILE_FORMAT,
  version: 1,
  name,
  appearance,
});

const HEX = /^#[0-9a-f]{6}$/i;
const knownFont = (id: unknown) => typeof id === 'string' && FONTS.some((f) => f.id === id);
const clamp = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/**
 * Reads a theme file, keeping only fields it understands and values in range,
 * so a malformed or hostile file can never inject CSS or break the layout.
 */
export function parseThemeFile(text: string): ThemeFile {
  const data = JSON.parse(text) as Partial<ThemeFile> | null;
  if (!data || data.format !== THEME_FILE_FORMAT || typeof data.appearance !== 'object') {
    throw new Error('not a cube-timer theme file');
  }
  const a = data.appearance as Partial<Appearance>;
  const d = DEFAULT_APPEARANCE;
  return toThemeFile(typeof data.name === 'string' ? data.name.slice(0, 60) : 'Imported theme', {
    themeId: THEMES.some((t) => t.id === a.themeId) ? a.themeId! : d.themeId,
    style: SURFACE_STYLES.some((st) => st.id === a.style) ? a.style! : null,
    accent: typeof a.accent === 'string' && HEX.test(a.accent) ? a.accent : null,
    uiFont: knownFont(a.uiFont) ? a.uiFont! : d.uiFont,
    timerFont: knownFont(a.timerFont) ? a.timerFont! : d.timerFont,
    scrambleFont: knownFont(a.scrambleFont) ? a.scrambleFont! : d.scrambleFont,
    scrambleScale: clamp(a.scrambleScale, 0.7, 1.6, d.scrambleScale),
    timerScale: clamp(a.timerScale, 0.6, 1.4, d.timerScale),
    gradient: typeof a.gradient === 'boolean' ? a.gradient : d.gradient,
    reducedMotion: typeof a.reducedMotion === 'boolean' ? a.reducedMotion : d.reducedMotion,
    panelShadow: typeof a.panelShadow === 'boolean' ? a.panelShadow : d.panelShadow,
  });
}
