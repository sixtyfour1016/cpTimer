/** sRGB to CIE Lab (D65) and colour classification against calibration centroids. */
import type { Calibration, ColorLabel } from '@cube/contracts';

export type Lab = [number, number, number];

export const COLORS: readonly ColorLabel[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** r, g, b in 0..255 (fractional values are rounded). */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = LINEAR[Math.round(r)]!;
  const G = LINEAR[Math.round(g)]!;
  const B = LINEAR[Math.round(b)]!;
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
  const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Lightness counts half: shading changes L far more than hue. */
export const L_WEIGHT = 0.5;

export function labDistance(p: Lab, q: Lab): number {
  const dl = (p[0] - q[0]) * L_WEIGHT;
  return Math.sqrt(dl * dl + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
}

const TYPICAL_RGB: Record<ColorLabel, [number, number, number]> = {
  W: [225, 225, 222],
  Y: [235, 210, 40],
  G: [25, 150, 65],
  B: [15, 75, 180],
  R: [185, 25, 35],
  O: [245, 125, 25],
};

/** Typical sticker colours under neutral light; `calibrate` should replace this. */
export function defaultCalibration(): Calibration {
  const centroids = Object.fromEntries(COLORS.map((c) => [c, rgbToLab(...TYPICAL_RGB[c])])) as Calibration['centroids'];
  return { centroids, space: 'lab' };
}

/** Typical skin, used to reject stickers covered by fingers. */
export const SKIN_LAB: readonly Lab[] = [rgbToLab(220, 170, 140), rgbToLab(190, 130, 100), rgbToLab(140, 90, 65)];

export interface Classification {
  color: ColorLabel | null;
  confidence: number;
  probs: Partial<Record<ColorLabel, number>>;
  distance: number;
}

/**
 * Nearest centroid with a confidence from the margin to the runner-up and the
 * absolute distance. Returns null when the colour fits nothing (or fits skin best).
 */
export function classify(lab: Lab, calibration: Calibration, maxDistance = 32): Classification {
  const d = COLORS.map((c) => labDistance(lab, calibration.centroids[c] as Lab));
  let best = 0;
  for (let i = 1; i < 6; i++) if (d[i]! < d[best]!) best = i;
  const second = Math.min(...d.filter((_, i) => i !== best));
  const skin = Math.min(...SKIN_LAB.map((s) => labDistance(lab, s)));
  // Soft assignment for `probs`.
  const tau = 6;
  const ex = d.map((x) => Math.exp(-(x - d[best]!) / tau));
  const sum = ex.reduce((a, b) => a + b, 0);
  const probs = Object.fromEntries(COLORS.map((c, i) => [c, ex[i]! / sum])) as Partial<Record<ColorLabel, number>>;
  const d1 = d[best]!;
  if (d1 > maxDistance || skin < d1 * 0.8) return { color: null, confidence: 0, probs, distance: d1 };
  const margin = 1 - Math.exp(-(second - d1) / 8);
  const fit = d1 < maxDistance * 0.5 ? 1 : 1 - (d1 - maxDistance * 0.5) / (maxDistance * 0.5);
  return { color: COLORS[best]!, confidence: Math.max(0, Math.min(1, margin * fit)), probs, distance: d1 };
}
