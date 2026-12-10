/**
 * Session statistics: means, trimmed averages (ao5, ao12, ao100…), rolling
 * averages and session summaries.
 *
 * Every function takes results oldest first and returns milliseconds,
 * unrounded. DNF is `Infinity` and "not enough solves" is `NaN`; formatMs()
 * shows them as "DNF" and "-". Round for display with formatMs(…, { mode: 'round' }),
 * which matches WCA regulation 9f2 for averages.
 *
 * A DNF counts as the worst time, so an average with more DNFs than trimmed
 * results is a DNF. That falls out of the arithmetic: a remaining Infinity
 * makes the sum Infinity.
 */
import { effectiveMs, isDnf, type Result } from './result.js';

/**
 * Results dropped from each end of an average of `n`: 5 % rounded up, which
 * gives WCA's 1 for ao5 and the usual 1 for ao12, 3 for ao50 and 5 for ao100.
 */
export const trimFor = (n: number): number => Math.ceil(n * 0.05);

/** Plain mean of all results; any DNF makes it a DNF (WCA mean of 3). */
export function mean(results: readonly Result[]): number {
  if (results.length === 0) return NaN;
  return results.reduce((sum, r) => sum + effectiveMs(r), 0) / results.length;
}

/** Trimmed average of exactly these results. */
export function average(results: readonly Result[], trim = trimFor(results.length)): number {
  if (results.length === 0 || results.length <= 2 * trim) return NaN;
  return trimmedMean(
    results.map(effectiveMs).sort((a, b) => a - b),
    trim,
  );
}

function trimmedMean(sorted: readonly number[], trim: number): number {
  let sum = 0;
  for (let i = trim; i < sorted.length - trim; i++) sum += sorted[i]!;
  return sum / (sorted.length - 2 * trim);
}

/** Average of the last `n` results (current ao`n`). NaN if there are fewer than `n`. */
export function currentAverage(results: readonly Result[], n: number, trim = trimFor(n)): number {
  return results.length < n ? NaN : average(results.slice(-n), trim);
}

/**
 * The average of `n` ending at every index: element i is the ao`n` of
 * results[i-n+1..i], NaN where there are fewer than `n` results so far.
 *
 * Keeps the window sorted, so each step is O(n) rather than O(n log n);
 * a 10 000-solve session's rolling ao1000 takes about 10^7 operations.
 */
export function rollingAverages(results: readonly Result[], n: number, trim = trimFor(n)): number[] {
  if (n <= 2 * trim) throw new RangeError(`cannot trim ${trim} from each end of ${n}`);
  const out = new Array<number>(results.length).fill(NaN);
  const window: number[] = [];
  results.forEach((r, i) => {
    insertSorted(window, effectiveMs(r));
    if (i >= n) removeSorted(window, effectiveMs(results[i - n]!));
    if (i >= n - 1) out[i] = trimmedMean(window, trim);
  });
  return out;
}

/** Best (lowest) ao`n` in the session, with the index of the solve that ends it. */
export function bestAverage(
  results: readonly Result[],
  n: number,
  trim = trimFor(n),
): { ms: number; endIndex: number } | null {
  const rolling = rollingAverages(results, n, trim);
  let best: { ms: number; endIndex: number } | null = null;
  rolling.forEach((ms, endIndex) => {
    if (!Number.isNaN(ms) && (best === null || ms < best.ms)) best = { ms, endIndex };
  });
  return best;
}

/** Which averages a summary reports: a mean of 3 is `{ n: 3, trim: 0 }`. */
export interface AverageSpec {
  label: string;
  n: number;
  trim: number;
}

export const ao = (n: number): AverageSpec => ({ label: `ao${n}`, n, trim: trimFor(n) });
export const mo = (n: number): AverageSpec => ({ label: `mo${n}`, n, trim: 0 });

export const DEFAULT_AVERAGES: readonly AverageSpec[] = [mo(3), ao(5), ao(12), ao(50), ao(100), ao(1000)];

export interface SessionSummary {
  count: number;
  /** Results that are not DNF. */
  solved: number;
  /** Best single, Infinity if every result is a DNF, NaN if there are none. */
  best: number;
  /** Worst non-DNF single. */
  worst: number;
  /** Mean of non-DNF results, as csTimer's session mean. */
  mean: number;
  /** Median of all results, DNFs counting as worst. */
  median: number;
  /** Population standard deviation of non-DNF results. */
  stdDev: number;
  averages: Array<AverageSpec & { current: number; best: number; bestEndIndex: number | null }>;
}

export function summarize(
  results: readonly Result[],
  specs: readonly AverageSpec[] = DEFAULT_AVERAGES,
): SessionSummary {
  const times = results.filter((r) => !isDnf(r)).map(effectiveMs);
  const m = times.length ? times.reduce((a, b) => a + b, 0) / times.length : NaN;
  const variance = times.length ? times.reduce((s, t) => s + (t - m) ** 2, 0) / times.length : NaN;
  return {
    count: results.length,
    solved: times.length,
    best: results.length === 0 ? NaN : times.length ? Math.min(...times) : Infinity,
    worst: times.length ? Math.max(...times) : NaN,
    mean: m,
    median: median(results),
    stdDev: Math.sqrt(variance),
    averages: specs.map((spec) => {
      const best = bestAverage(results, spec.n, spec.trim);
      return {
        ...spec,
        current: currentAverage(results, spec.n, spec.trim),
        best: best?.ms ?? NaN,
        bestEndIndex: best?.endIndex ?? null,
      };
    }),
  };
}

/** Median effective time; DNFs count as worst, so a majority of DNFs gives a DNF. */
export function median(results: readonly Result[]): number {
  if (results.length === 0) return NaN;
  const sorted = results.map(effectiveMs).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) return sorted[mid]!;
  const [a, b] = [sorted[mid - 1]!, sorted[mid]!];
  return b === Infinity ? Infinity : (a + b) / 2;
}

/**
 * Best and worst possible average (BPA/WPA) of the last `n - 1` results plus
 * one more: the ao`n` if the next solve were instant, and if it were a DNF.
 * Null with fewer than `n - 1` results.
 */
export function possibleAverages(
  results: readonly Result[],
  n: number,
  trim = trimFor(n),
): { best: number; worst: number } | null {
  if (results.length < n - 1) return null;
  const window = results.slice(-(n - 1));
  return {
    best: average([...window, { timeMs: 0, penalty: 'OK' }], trim),
    worst: average([...window, { timeMs: 0, penalty: 'DNF' }], trim),
  };
}

/**
 * The slowest next single that would still set a new best ao`n`, or null if
 * no time can (or there is no best yet). A DNF never can: the window ending
 * at the latest solve shares the other n - 1 results and is already counted.
 */
export function timeToBeat(results: readonly Result[], n: number, trim = trimFor(n)): number | null {
  const best = bestAverage(results, n, trim);
  if (best === null || results.length < n - 1) return null;
  const window = results.slice(-(n - 1));
  const avgWith = (ms: number) => average([...window, { timeMs: ms, penalty: 'OK' }], trim);
  if (!(avgWith(0) < best.ms)) return null;
  // The average is non-decreasing in the next time, so binary search the last time that still beats it.
  let lo = 0;
  let hi = 24 * 3600 * 1000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (avgWith(mid) < best.ms) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Insert into an ascending array, keeping it sorted. */
function insertSorted(arr: number[], value: number): void {
  arr.splice(lowerBound(arr, value), 0, value);
}

/** Remove one occurrence of a value known to be present. */
function removeSorted(arr: number[], value: number): void {
  arr.splice(lowerBound(arr, value), 1);
}

function lowerBound(arr: readonly number[], value: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
