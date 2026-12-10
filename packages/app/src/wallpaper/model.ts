/** Wallpaper settings: pure data and helpers, no DOM. Stored as `settings.wallpaper`. */

export type WallpaperKind = 'none' | 'gradient' | 'image' | 'animated';
export type ImageFit = 'cover' | 'contain' | 'tile';
export type AnimatedPreset = 'aurora' | 'gradient-drift' | 'particles' | 'starfield' | 'waves';

export interface Wallpaper {
  kind: WallpaperKind;
  gradient: { from: string; to: string; angle: number };
  /** The uploaded picture (a row in the `wallpapers` table); absent until one is chosen. */
  image?: { id: string; fit: ImageFit };
  animated: {
    preset: AnimatedPreset;
    /** 0.25 (slow) to 2 (fast). */
    speed: number;
    /** 0.1 (subtle) to 1 (vivid); also scales particle and star counts. */
    intensity: number;
    colours: [string, string, string?];
  };
  /** Darkening overlay, 0 to 0.8. */
  dim: number;
  /** Blur in px, 0 to 24. */
  blur: number;
  /** Freeze the animation (to a still frame) while a solve is running. */
  pauseWhileSolving: boolean;
}

export const KINDS: ReadonlyArray<readonly [WallpaperKind, string]> = [
  ['none', 'None'],
  ['gradient', 'Gradient'],
  ['image', 'Image'],
  ['animated', 'Animated'],
];
export const FITS: ReadonlyArray<readonly [ImageFit, string]> = [
  ['cover', 'Cover'],
  ['contain', 'Contain'],
  ['tile', 'Tile'],
];
export const PRESETS: ReadonlyArray<{ id: AnimatedPreset; name: string; colours: [string, string, string?] }> = [
  { id: 'aurora', name: 'Aurora', colours: ['#0b1d3a', '#38bdf8', '#a78bfa'] },
  { id: 'gradient-drift', name: 'Gradient drift', colours: ['#1e1b4b', '#ec4899', '#f59e0b'] },
  { id: 'particles', name: 'Particles', colours: ['#0f172a', '#60a5fa', '#f472b6'] },
  { id: 'starfield', name: 'Starfield', colours: ['#05060f', '#ffffff', '#93c5fd'] },
  { id: 'waves', name: 'Waves', colours: ['#0c4a6e', '#22d3ee', '#818cf8'] },
];

export const SPEED_RANGE = [0.25, 2] as const;
export const INTENSITY_RANGE = [0.1, 1] as const;
export const DIM_MAX = 0.8;
export const BLUR_MAX = 24;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'] as const;
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',');

export const DEFAULT_WALLPAPER: Wallpaper = {
  kind: 'none',
  gradient: { from: '#1e3a8a', to: '#7c3aed', angle: 160 },
  animated: { preset: 'aurora', speed: 1, intensity: 0.6, colours: ['#0b1d3a', '#38bdf8', '#a78bfa'] },
  dim: 0.2,
  blur: 0,
  pauseWhileSolving: true,
};

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v: unknown, fallback: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);
const num = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
const pick = <T extends string>(v: unknown, all: readonly T[], fallback: T): T => (all.includes(v as T) ? (v as T) : fallback);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});

/** Anything stored (or hand-edited) becomes a valid wallpaper: bad fields get defaults, numbers are clamped. */
export function normaliseWallpaper(raw: unknown): Wallpaper {
  const d = DEFAULT_WALLPAPER;
  const r = obj(raw);
  const g = obj(r.gradient);
  const a = obj(r.animated);
  const img = obj(r.image);
  const cols = Array.isArray(a.colours) ? a.colours : [];
  const preset = pick(a.preset, PRESETS.map((p) => p.id), d.animated.preset);
  const presetColours = PRESETS.find((p) => p.id === preset)!.colours;
  const third = hex(cols[2], presetColours[2] ?? presetColours[1]);
  const out: Wallpaper = {
    kind: pick(r.kind, KINDS.map(([k]) => k), d.kind),
    gradient: {
      from: hex(g.from, d.gradient.from),
      to: hex(g.to, d.gradient.to),
      angle: Math.round(num(g.angle, 0, 360, d.gradient.angle)),
    },
    animated: {
      preset,
      speed: num(a.speed, ...SPEED_RANGE, d.animated.speed),
      intensity: num(a.intensity, ...INTENSITY_RANGE, d.animated.intensity),
      colours: [hex(cols[0], presetColours[0]), hex(cols[1], presetColours[1]), third],
    },
    dim: num(r.dim, 0, DIM_MAX, d.dim),
    blur: num(r.blur, 0, BLUR_MAX, d.blur),
    pauseWhileSolving: typeof r.pauseWhileSolving === 'boolean' ? r.pauseWhileSolving : d.pauseWhileSolving,
  };
  if (typeof img.id === 'string' && img.id.length > 0 && img.id.length <= 80) {
    out.image = { id: img.id, fit: pick(img.fit, FITS.map(([f]) => f), 'cover') };
  }
  return out;
}

/** Whether the wallpaper changes anything: false for `none` and for `image` with no picture chosen. */
export const isActive = (w: Wallpaper): boolean => w.kind === 'gradient' || w.kind === 'animated' || (w.kind === 'image' && !!w.image);

/** A readable error for a file that cannot be a wallpaper, or null when it is fine. */
export function imageError(file: { type: string; size: number }): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Use a PNG, JPEG, WebP, GIF or AVIF picture.';
  if (file.size > MAX_IMAGE_BYTES) return `That picture is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${MAX_IMAGE_BYTES / 1048576} MB.`;
  if (file.size === 0) return 'That file is empty.';
  return null;
}

export const gradientCss = (g: Wallpaper['gradient']): string => `linear-gradient(${g.angle}deg, ${g.from}, ${g.to})`;

/** Linear mix of two #rrggbb colours (t = 0 gives a, 1 gives b). */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = (i: number) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0');
  return `#${c(0)}${c(1)}${c(2)}`;
}

export const withAlpha = (h: string, alpha: number): string => {
  const p = (i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgba(${p(0)}, ${p(1)}, ${p(2)}, ${Math.min(1, Math.max(0, alpha)).toFixed(3)})`;
};

/** Switching preset also switches to that preset's colours. */
export const withPreset = (w: Wallpaper, preset: AnimatedPreset): Wallpaper => ({
  ...w,
  animated: { ...w.animated, preset, colours: PRESETS.find((p) => p.id === preset)!.colours },
});
