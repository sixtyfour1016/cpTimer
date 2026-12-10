/** Pure helpers behind the charts (windowing, down-sampling, buckets, ranges), unit-tested without a DOM. */

/** More visible points than this are down-sampled for drawing. */
export const MAX_DRAWN = 1500;
/** The histogram never draws more bars than this; the bucket widens to fit. */
export const MAX_BINS = 60;

export type DotSizeName = 'small' | 'medium' | 'large';
const RADII: Record<DotSizeName, number> = { small: 2, medium: 3, large: 4.5 };
export const dotRadius = (size: DotSizeName): number => RADII[size] ?? RADII.medium;
export const HOVER_EXTRA = 2;

/** Index of the first drawn result for a window (0 = all). */
export const windowStart = (total: number, window: number): number =>
  window <= 0 ? 0 : Math.max(0, total - window);

/**
 * Indices (ascending, into `values`) to draw when there are more than `max`.
 * Keeps every k-th point plus the first, last, best and worst finite value.
 */
export function downsample(values: readonly number[], max = MAX_DRAWN): number[] {
  const n = values.length;
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const k = Math.ceil(n / max);
  const keep = new Set<number>();
  for (let i = 0; i < n; i += k) keep.add(i);
  keep.add(0);
  keep.add(n - 1);
  let best = -1;
  let worst = -1;
  for (let i = 0; i < n; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    if (best < 0 || v < values[best]!) best = i;
    if (worst < 0 || v > values[worst]!) worst = i;
  }
  if (best >= 0) keep.add(best);
  if (worst >= 0) keep.add(worst);
  return [...keep].sort((a, b) => a - b);
}

/** Histogram bucket width in ms: the automatic choice, or the picked one widened until at most MAX_BINS fit. */
export function chooseBucket(option: string, lo: number, hi: number): number {
  let bucket = Number(option);
  if (!Number.isFinite(bucket) || bucket <= 0) bucket = hi - lo > 20_000 ? 5000 : hi - lo > 6000 ? 1000 : 500;
  while ((hi - lo) / bucket > MAX_BINS) bucket *= 2;
  return bucket;
}

/** The 2nd to 98th percentile range of a series, padded; null when it has no finite value. */
export function percentileRange(values: readonly number[]): { lo: number; hi: number } | null {
  const finite = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (finite.length === 0) return null;
  return { lo: finite[Math.floor(finite.length * 0.02)]!, hi: finite[Math.ceil(finite.length * 0.98) - 1]! };
}

/**
 * The y axis' [yMin, yMax]. Based on the drawn series only: singles when dots
 * are on, else the visible average lines, else (nothing enabled) the singles.
 */
export function yRange(singles: readonly number[], lines: readonly (readonly number[])[], showSingles: boolean): { yMin: number; yMax: number } | null {
  const lineVals = lines.flat();
  const source = showSingles || lineVals.every((v) => !Number.isFinite(v)) ? singles : lineVals;
  const r = percentileRange(source);
  if (!r) return null;
  const span = Math.max(r.hi - r.lo, 500);
  return { yMin: Math.max(0, r.lo - span * 0.08), yMax: r.hi + span * 0.08 };
}

const isNiceStep = (ms: number): boolean => {
  if (ms <= 0) return false;
  const m = ms / 10 ** Math.floor(Math.log10(ms));
  return [1, 2, 2.5, 5].some((n) => Math.abs(m - n) < 1e-9);
};

/**
 * Histogram x-axis labels: round values (1, 2, 2.5 or 5 times a power of ten) that sit on bin edges,
 * at least `minPx` apart. `barW` is one bar's width in pixels.
 */
export function histogramLabels(first: number, bucket: number, count: number, barW: number, minPx = 44): { values: number[]; decimals: 0 | 1 | 2 } {
  const minK = Math.max(1, Math.ceil(minPx / Math.max(barW, 1e-6)));
  let k = minK;
  // The nearest k at or above the minimum whose step is round; a few tries is plenty.
  for (let t = 0; t < 40 && !isNiceStep(bucket * k); t++) k++;
  if (!isNiceStep(bucket * k)) k = minK;
  const step = bucket * k;
  const end = first + count * bucket;
  const values: number[] = [];
  for (let v = Math.ceil(first / step - 1e-9) * step; v <= end + 1e-6; v += step) values.push(Math.round(v * 1000) / 1000);
  const decimals = step % 1000 === 0 ? 0 : step % 100 === 0 ? 1 : 2;
  return { values, decimals };
}
