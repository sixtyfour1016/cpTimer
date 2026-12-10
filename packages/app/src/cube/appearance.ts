/**
 * How the 3x3 looks, everywhere it is drawn (scramble preview, 3D and 2D, the
 * solve replay): sticker colours, body colour, and the 3D model. One setting,
 * pure and tested; the renderers only read it.
 */

export const CUBE_FACES = ['U', 'R', 'F', 'D', 'L', 'B'] as const;
export type CubeFace = (typeof CUBE_FACES)[number];
export type Palette = Record<CubeFace, string>;

export const CUBE_MODELS = ['speedcube', 'classic'] as const;
export type CubeModel = (typeof CUBE_MODELS)[number];

export interface CubeAppearance {
  /** Name of the preset the palette came from, or 'custom' once any colour is edited. */
  preset: string;
  palette: Palette;
  /** The plastic showing between stickers. */
  body: string;
  /** 3D model: the detailed speedcube, or the plain rounded cube. */
  model: CubeModel;
}

export interface Preset {
  id: string;
  name: string;
  palette: Palette;
}

/** Colours are #rrggbb. */
export const PRESETS: readonly Preset[] = [
  { id: 'standard', name: 'Standard', palette: { U: '#f4f4f0', R: '#dc2b34', F: '#14b25a', D: '#f9cf16', L: '#ff7d1c', B: '#1d62d9' } },
  // Japanese scheme: same colours, blue and green swap sides.
  { id: 'japanese', name: 'Japanese', palette: { U: '#f4f4f0', R: '#dc2b34', F: '#1d62d9', D: '#f9cf16', L: '#ff7d1c', B: '#14b25a' } },
  // Okabe-Ito based; every pair stays apart for the common colour-vision differences.
  { id: 'colourblind', name: 'Colour-blind safe', palette: { U: '#f4f4f0', R: '#d55e00', F: '#009e73', D: '#f0e442', L: '#cc79a7', B: '#0072b2' } },
  { id: 'highcontrast', name: 'High contrast', palette: { U: '#ffffff', R: '#ff0000', F: '#00c000', D: '#ffee00', L: '#ff8800', B: '#0040ff' } },
  { id: 'pastel', name: 'Pastel', palette: { U: '#fbfaf5', R: '#f08a8f', F: '#8fd6a6', D: '#fbe58a', L: '#f7b47a', B: '#8fb4ee' } },
];

export const DEFAULT_APPEARANCE_CUBE: CubeAppearance = {
  preset: 'standard',
  palette: PRESETS[0]!.palette,
  body: '#121317',
  model: 'speedcube',
};

const HEX = /^#[0-9a-f]{6}$/i;
const colour = (v: unknown, fallback: string): string => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : fallback);

const sameColours = (a: Palette, b: Palette) => CUBE_FACES.every((f) => a[f].toLowerCase() === b[f].toLowerCase());

/** Valid appearance from whatever is stored (missing, partial or garbage). */
export function normaliseCube(stored: unknown): CubeAppearance {
  const o = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {};
  const p = typeof o.palette === 'object' && o.palette !== null ? (o.palette as Record<string, unknown>) : {};
  const d = DEFAULT_APPEARANCE_CUBE;
  const palette = Object.fromEntries(CUBE_FACES.map((f) => [f, colour(p[f], d.palette[f])])) as Palette;
  const match = PRESETS.find((x) => sameColours(x.palette, palette));
  return {
    preset: match?.id ?? 'custom',
    palette,
    body: colour(o.body, d.body),
    model: (CUBE_MODELS as readonly unknown[]).includes(o.model) ? (o.model as CubeModel) : d.model,
  };
}

/** Choosing a preset replaces the palette (body and model stay). */
export const withPreset = (a: CubeAppearance, id: string): CubeAppearance => {
  const preset = PRESETS.find((p) => p.id === id);
  return preset ? { ...a, preset: preset.id, palette: { ...preset.palette } } : a;
};

/** Editing one colour; the result is a preset again if it happens to match one. */
export const withColour = (a: CubeAppearance, face: CubeFace, value: string): CubeAppearance =>
  normaliseCube({ ...a, palette: { ...a.palette, [face]: value } });

/** The CSS custom properties the 3D scene and the 2D net read. */
export const cubeCssVars = (a: CubeAppearance): Record<string, string> => ({
  ...Object.fromEntries(CUBE_FACES.map((f) => [`--c3-${f}`, a.palette[f]])),
  '--c3-body': a.body,
});
