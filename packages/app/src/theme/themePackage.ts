/**
 * Theme packages: a complete theme (colours, surface style, fonts) as a JSON
 * file, the unit the theme marketplace distributes and that anyone can share.
 *
 * A package is plain data, never code, and every value is checked against a
 * strict pattern before use, so a package from anywhere cannot inject CSS,
 * run script or break the layout. Installed themes live in settings (so they
 * are in backups) with ids prefixed `pkg:`, which can never clash with a
 * built-in theme.
 */
import { FONTS, SURFACE_STYLES, readableOn, type Appearance, type SurfaceStyle, type Theme, type ThemeColors } from './themes.js';
import { THEME_FILE_FORMAT } from './themeFile.js';
import { parseExtras, type ThemeExtras } from './themeExtras.js';

/** 3 added the optional extras (cube, wallpaper, sounds, layout, panel options); 2 still reads. */
export const PACKAGE_VERSION = 3;
const READABLE_VERSIONS: readonly unknown[] = [2, 3];
export const INSTALLED_PREFIX = 'pkg:';

export interface ThemePackage {
  format: typeof THEME_FILE_FORMAT;
  version: typeof PACKAGE_VERSION;
  /** Lowercase letters, digits and dashes; unique within the marketplace. */
  id: string;
  name: string;
  author?: string;
  description?: string;
  theme: {
    dark: boolean;
    style?: SurfaceStyle;
    colors: ThemeColors;
    fonts?: { ui: string; timer: string; scramble: string };
    gradient?: boolean;
  };
  /** The rest of a global theme, each part optional. */
  extras?: ThemeExtras;
}

/** A theme installed from a package: a normal theme plus where it came from. */
export interface InstalledTheme extends Theme {
  author?: string;
  description?: string;
  /** The package id it was installed from (the theme id is `pkg:` + this). */
  packageId: string;
  extras?: ThemeExtras;
}

const REQUIRED_COLORS = [
  'bg',
  'bg2',
  'panel',
  'panelStrong',
  'border',
  'text',
  'muted',
  'accent',
  'onAccent',
  'ready',
  'holding',
  'inspect',
  'danger',
] as const satisfies ReadonlyArray<keyof ThemeColors>;

/** #rgb, #rrggbb, #rrggbbaa, or rgb()/rgba() with plain numbers: nothing that could close a CSS value. */
const COLOR = /^(#[0-9a-f]{3}|#[0-9a-f]{6}|#[0-9a-f]{8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*(0|1|0?\.\d+)\s*)?\))$/i;
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const knownFont = (v: unknown): v is string => typeof v === 'string' && FONTS.some((f) => f.id === v);

export const isColor = (v: unknown): v is string => typeof v === 'string' && COLOR.test(v.trim());

/** Reads a package (parsed JSON), or throws saying what is wrong with it. */
export function parseThemePackage(data: unknown): ThemePackage {
  const d = record(data);
  if (d.format !== THEME_FILE_FORMAT || !READABLE_VERSIONS.includes(d.version)) throw new Error('not a theme package');
  if (typeof d.id !== 'string' || !ID.test(d.id)) throw new Error('the theme id must be lowercase letters, digits and dashes');
  const name = text(d.name, 40);
  if (!name) throw new Error('the theme has no name');
  const t = record(d.theme);
  const c = record(t.colors);
  const colors = {} as ThemeColors;
  for (const key of REQUIRED_COLORS) {
    if (!isColor(c[key])) throw new Error(`the colour "${key}" is missing or not a colour`);
    colors[key] = (c[key] as string).trim();
  }
  for (const key of ['control', 'pb', 'shadowColor', 'link', 'logo', 'logoBack'] as const) {
    if (c[key] === undefined) continue;
    if (!isColor(c[key])) throw new Error(`the colour "${key}" is not a colour`);
    colors[key] = (c[key] as string).trim();
  }
  const f = record(t.fonts);
  const fonts = knownFont(f.ui) && knownFont(f.timer) && knownFont(f.scramble) ? { ui: f.ui, timer: f.timer, scramble: f.scramble } : undefined;
  const style = SURFACE_STYLES.find((st) => st.id === t.style)?.id;
  const extras = parseExtras(d.extras);
  return {
    format: THEME_FILE_FORMAT,
    version: PACKAGE_VERSION,
    id: d.id,
    name,
    ...(text(d.author, 60) && { author: text(d.author, 60) }),
    ...(text(d.description, 200) && { description: text(d.description, 200) }),
    theme: {
      dark: typeof t.dark === 'boolean' ? t.dark : readableOn(hexOf(colors.bg)) === '#ffffff',
      ...(style && { style }),
      colors,
      ...(fonts && { fonts }),
      ...(typeof t.gradient === 'boolean' && { gradient: t.gradient }),
    },
    ...(extras && { extras }),
  };
}

/** Six-digit hex for a #rgb or #rrggbb colour (others count as black, for the dark guess only). */
const hexOf = (c: string): string => {
  const m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  return /^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : '#000000';
};

export const toInstalled = (p: ThemePackage): InstalledTheme => ({
  id: INSTALLED_PREFIX + p.id,
  packageId: p.id,
  name: p.name,
  ...(p.author && { author: p.author }),
  ...(p.description && { description: p.description }),
  ...p.theme,
  ...(p.extras && { extras: p.extras }),
});

/** The installed list with this package added, or replacing an older copy of it (an update). */
export const installTheme = (list: readonly InstalledTheme[], p: ThemePackage): InstalledTheme[] => {
  const next = toInstalled(p);
  const at = list.findIndex((t) => t.id === next.id);
  return at < 0 ? [...list, next] : list.map((t, i) => (i === at ? next : t));
};

export const removeTheme = (list: readonly InstalledTheme[], id: string): InstalledTheme[] => list.filter((t) => t.id !== id);

/**
 * After removing a theme: an appearance that used it goes back to the default
 * look, including the fonts and gradient the removed theme had brought with it;
 * sizes and motion stay the user's.
 */
export const appearanceWithout = (a: Appearance, removedId: string, defaults: Appearance): Appearance =>
  a.themeId === removedId
    ? {
        ...a,
        themeId: defaults.themeId,
        accent: null,
        style: null,
        uiFont: defaults.uiFont,
        timerFont: defaults.timerFont,
        scrambleFont: defaults.scrambleFont,
        gradient: defaults.gradient,
      }
    : a;

/** Installed themes from stored settings: each re-checked, anything invalid or duplicated dropped. */
export function normaliseInstalled(stored: unknown): InstalledTheme[] {
  if (!Array.isArray(stored)) return [];
  const out: InstalledTheme[] = [];
  for (const item of stored) {
    const t = record(item);
    try {
      const p = parseThemePackage({
        format: THEME_FILE_FORMAT,
        version: PACKAGE_VERSION,
        id: t.packageId,
        name: t.name,
        author: t.author,
        description: t.description,
        theme: { dark: t.dark, style: t.style, colors: t.colors, fonts: t.fonts, gradient: t.gradient },
        extras: t.extras,
      });
      if (!out.some((o) => o.packageId === p.id)) out.push(toInstalled(p));
    } catch {
      // A damaged entry is dropped; the rest still load.
    }
  }
  return out;
}

/** The theme in use, with the user's accent and style, as a package to share. */
export function toThemePackage(theme: Theme, a: Appearance, id: string, name: string): ThemePackage {
  const colors = { ...theme.colors, ...(a.accent && { accent: a.accent, onAccent: readableOn(a.accent) }) };
  const style = a.style ?? theme.style;
  return {
    format: THEME_FILE_FORMAT,
    version: PACKAGE_VERSION,
    id,
    name,
    theme: {
      dark: theme.dark,
      ...(style && { style }),
      colors,
      fonts: { ui: a.uiFont, timer: a.timerFont, scramble: a.scrambleFont },
      gradient: a.gradient,
    },
  };
}
