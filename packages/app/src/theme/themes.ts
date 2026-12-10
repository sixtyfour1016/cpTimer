/**
 * Built-in themes. A theme is a set of colour tokens plus a surface style;
 * applyAppearance() writes the colours to CSS custom properties and the style
 * to data-style on <html>, so every component styles itself from var(--…)
 * and stylesheet rules, and a theme switch never re-renders React.
 */

/**
 * How surfaces are drawn, independent of colour:
 * soft (rounded, lightly frosted), glass (deep blur, specular edges, over a
 * vivid backdrop) and terminal (square, ruled, monospace, no effects).
 */
export type SurfaceStyle = 'soft' | 'glass' | 'terminal' | 'classic';
export const SURFACE_STYLES: readonly { id: SurfaceStyle; name: string }[] = [
  { id: 'soft', name: 'Soft' },
  { id: 'glass', name: 'Liquid glass' },
  { id: 'terminal', name: 'Terminal' },
  { id: 'classic', name: 'Classic' },
];

export interface ThemeColors {
  /** Page background, and the second stop of the background gradient. */
  bg: string;
  bg2: string;
  /** Raised surfaces (cards, sidebar). Use rgba for the glass effect over the gradient. */
  panel: string;
  panelStrong: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  /** Text on an accent-filled button. */
  onAccent: string;
  ready: string;
  holding: string;
  inspect: string;
  danger: string;
  /** Fill of ordinary buttons and pickers (csTimer's pink buttons); unset = a tint of the text colour. */
  control?: string;
  /** Personal-best cells in the times list (csTimer's col-pbs); unset = the accent. */
  pb?: string;
  /** Colour of the panel glow (csTimer draws it in the text colour); unset = a neutral shadow. */
  shadowColor?: string;
  /** Accent used as text, such as links (csTimer's col-link), when it must differ from the selected fill; unset = the accent. */
  link?: string;
  /** The wordmark's colour and backing box (csTimer's yellow-on-black logo); unset = plain text. */
  logo?: string;
  logoBack?: string;
}

export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  colors: ThemeColors;
  /** Defaults to soft. */
  style?: SurfaceStyle;
  /** Fonts chosen with the theme, e.g. monospace everywhere for a terminal. */
  fonts?: { ui: string; timer: string; scramble: string };
  /** Whether the theme wants the background gradient; unset leaves the user's choice. */
  gradient?: boolean;
}

export const THEMES: readonly Theme[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    dark: true,
    colors: {
      bg: '#0b0d12',
      bg2: '#151a2b',
      panel: 'rgba(22, 26, 38, 0.72)',
      panelStrong: '#181c28',
      border: 'rgba(255, 255, 255, 0.08)',
      text: '#eef0f6',
      muted: '#8b93a7',
      accent: '#7c9cff',
      onAccent: '#0b0d12',
      ready: '#4ade80',
      holding: '#f87171',
      inspect: '#fbbf24',
      danger: '#f87171',
    },
  },
  {
    id: 'aurora',
    name: 'Aurora',
    dark: true,
    colors: {
      bg: '#071316',
      bg2: '#1b1036',
      panel: 'rgba(16, 30, 38, 0.65)',
      panelStrong: '#10202a',
      border: 'rgba(160, 255, 230, 0.1)',
      text: '#e8fbf6',
      muted: '#86a8a3',
      accent: '#2dd4bf',
      onAccent: '#04201c',
      ready: '#a3e635',
      holding: '#fb7185',
      inspect: '#facc15',
      danger: '#fb7185',
    },
  },
  {
    id: 'ember',
    name: 'Ember',
    dark: true,
    colors: {
      bg: '#120b0a',
      bg2: '#2a1210',
      panel: 'rgba(38, 22, 20, 0.7)',
      panelStrong: '#24150f',
      border: 'rgba(255, 190, 160, 0.1)',
      text: '#fbefe9',
      muted: '#b0928a',
      accent: '#fb923c',
      onAccent: '#1f0d04',
      ready: '#86efac',
      holding: '#f87171',
      inspect: '#fde047',
      danger: '#f87171',
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    dark: false,
    colors: {
      bg: '#f5f4f0',
      bg2: '#e7ebf3',
      panel: 'rgba(255, 255, 255, 0.78)',
      panelStrong: '#ffffff',
      border: 'rgba(20, 24, 40, 0.1)',
      text: '#161a26',
      muted: '#5f6677',
      accent: '#3b5bdb',
      onAccent: '#ffffff',
      ready: '#15803d',
      holding: '#dc2626',
      inspect: '#b45309',
      danger: '#dc2626',
    },
  },
  {
    id: 'terminal',
    name: 'Terminal',
    dark: true,
    style: 'terminal',
    colors: {
      bg: '#0a0c0a',
      bg2: '#0a0c0a',
      panel: '#0d100d',
      panelStrong: '#0d100d',
      border: '#2f3a2f',
      text: '#d7e4d2',
      muted: '#6f8a6a',
      accent: '#5af78e',
      onAccent: '#061006',
      ready: '#5af78e',
      holding: '#ff5c57',
      inspect: '#f3f99d',
      danger: '#ff5c57',
    },
    fonts: { ui: 'jetbrains-mono', timer: 'jetbrains-mono', scramble: 'jetbrains-mono' },
  },

];

export interface FontChoice {
  id: string;
  name: string;
  stack: string;
  /** For a font shipped in one weight only (csTimer's Roboto Light). */
  weight?: number;
  /** Heading in font pickers; the app's own fonts have none. */
  group?: string;
  /** A display font with digits and few letters (the seven-segment ones): labels stay in the UI font. */
  digitsOnly?: boolean;
}

export const FONTS: readonly FontChoice[] = [
  { id: 'inter', name: 'Inter', stack: "'Inter Variable', system-ui, sans-serif" },
  { id: 'outfit', name: 'Outfit', stack: "'Outfit Variable', system-ui, sans-serif" },
  { id: 'space-grotesk', name: 'Space Grotesk', stack: "'Space Grotesk Variable', system-ui, sans-serif" },
  { id: 'jetbrains-mono', name: 'JetBrains Mono', stack: "'JetBrains Mono Variable', ui-monospace, monospace" },
  { id: 'roboto-mono', name: 'Roboto Mono', stack: "'Roboto Mono Variable', ui-monospace, monospace" },
  { id: 'system', name: 'System', stack: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif' },
  { id: 'arial', name: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  // csTimer's timer fonts, as freely licensed look-alikes (see lcdFonts.ts).
  { id: 'lcd', name: 'Digital', stack: "'DSEG7 Classic Bold', ui-monospace, monospace", group: 'csTimer', digitsOnly: true },
  { id: 'lcd-modern', name: 'Digital modern', stack: "'DSEG7 Modern', ui-monospace, monospace", group: 'csTimer', digitsOnly: true },
  { id: 'lcd-narrow', name: 'Digital narrow', stack: "'DSEG7 Classic Mini', ui-monospace, monospace", group: 'csTimer', digitsOnly: true },
  { id: 'lcd-italic', name: 'Digital italic', stack: "'DSEG7 Classic Italic', ui-monospace, monospace", group: 'csTimer', digitsOnly: true },
  { id: 'lcd-14', name: 'Digital 14-segment', stack: "'DSEG14 Classic', ui-monospace, monospace", group: 'csTimer', digitsOnly: true },
  { id: 'anton', name: 'Impact style (Anton)', stack: "Anton, Impact, 'Arial Narrow', sans-serif", group: 'csTimer' },
  { id: 'roboto', name: 'Roboto Light', stack: "Roboto, system-ui, sans-serif", weight: 300, group: 'csTimer' },
];

export interface Appearance {
  themeId: string;
  /** Overrides the theme's surface style; null keeps it. */
  style: SurfaceStyle | null;
  /** Overrides the theme's accent; null keeps it. */
  accent: string | null;
  uiFont: string;
  timerFont: string;
  scrambleFont: string;
  /** Scale for the scramble text, 0.7 to 1.6. */
  scrambleScale: number;
  /** Scale for the timer digits, 0.6 to 1.4. */
  timerScale: number;
  gradient: boolean;
  reducedMotion: boolean;
  /** Shadows around panels and dialogs (csTimer's "UI design: shadow / no shadow"). */
  panelShadow: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
  themeId: 'midnight',
  style: null,
  accent: null,
  uiFont: 'inter',
  timerFont: 'jetbrains-mono',
  scrambleFont: 'jetbrains-mono',
  scrambleScale: 1,
  timerScale: 1,
  gradient: true,
  reducedMotion: false,
  panelShadow: true,
};

/** Built-in themes, then installed ones (from the marketplace or a file). */
export const allThemes = (installed: readonly Theme[] = []): readonly Theme[] => [...THEMES, ...installed];

/** The theme with this id among the built-in and installed ones; the first built-in if it is gone (say, uninstalled). */
export const themeById = (id: string, installed: readonly Theme[] = []): Theme =>
  THEMES.find((t) => t.id === id) ?? installed.find((t) => t.id === id) ?? THEMES[0]!;
const fontStack = (id: string): string => (FONTS.find((f) => f.id === id) ?? FONTS[0]!).stack;

/** The appearance after picking a theme: its own accent, style and fonts. */
export function withTheme(a: Appearance, theme: Theme): Appearance {
  return {
    ...a,
    themeId: theme.id,
    accent: null,
    style: null,
    ...(theme.fonts && { uiFont: theme.fonts.ui, timerFont: theme.fonts.timer, scrambleFont: theme.fonts.scramble }),
    ...(theme.gradient !== undefined && { gradient: theme.gradient }),
  };
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Writes an appearance to CSS custom properties on the root element. */
export function applyAppearance(
  a: Appearance,
  installed: readonly Theme[] = [],
  root: HTMLElement = document.documentElement,
): void {
  const theme = themeById(a.themeId, installed);
  const colors = { ...theme.colors, ...(a.accent && { accent: a.accent, onAccent: readableOn(a.accent) }) };
  for (const [key, value] of Object.entries(colors)) root.style.setProperty(`--${kebab(key)}`, value);
  // Optional tokens: a theme without them must not keep the last theme's value.
  for (const optional of ['control', 'pb', 'shadowColor', 'link', 'logo', 'logoBack'] as const) if (!colors[optional]) root.style.removeProperty(`--${kebab(optional)}`);
  root.style.setProperty('--font-ui', fontStack(a.uiFont));
  root.style.setProperty('--font-timer', fontStack(a.timerFont));
  root.style.setProperty('--font-scramble', fontStack(a.scrambleFont));
  root.style.setProperty('--scramble-scale', String(a.scrambleScale));
  root.style.setProperty('--timer-scale', String(a.timerScale));
  root.style.colorScheme = theme.dark ? 'dark' : 'light';
  root.dataset.style = a.style ?? theme.style ?? 'soft';
  root.dataset.gradient = String(a.gradient);
  root.dataset.motion = a.reducedMotion ? 'reduced' : 'full';
  root.dataset.shadow = String(a.panelShadow !== false);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.bg);
  rememberLook(root);
}

/** Key for the last look, which index.html applies before the app loads (no flash of the default theme). */
export const LOOK_KEY = 'cptimer-look';

function rememberLook(root: HTMLElement): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify({ style: root.style.cssText, data: { ...root.dataset } }));
  } catch {
    // Private windows and blocked storage: the next start just shows the default theme first.
  }
}

/** Black or white, whichever reads better on a hex colour (WCAG relative luminance). */
export function readableOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.179 ? '#0b0d12' : '#ffffff';
}
