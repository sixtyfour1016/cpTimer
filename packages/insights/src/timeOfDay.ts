import { effectiveMs } from '@cube/timer';
import type { Ctx, InsightSolve } from './types.js';
import { chronological, mean, median, shifted } from './util.js';

export interface Slice {
  /** Band index 0-5 (4-hour bands from midnight) or weekday 0-6 (0 = Sunday). */
  key: number;
  count: number;
  /** Mean of the non-DNF solves; NaN if none. */
  mean: number;
  /**
   * Mean difference between each solve and the median of the 50 solves around it (25 each side).
   * Comparing with neighbours rather than the overall mean keeps improvement over the months
   * out of it: a band you only used lately is not "faster" just because you got faster.
   */
  deltaMs: number;
  dnfRate: number;
}

export const HOUR_BANDS = 6;
export const BAND_HOURS = 4;
export const NEIGHBOURS = 25;

/** How much each non-DNF solve differs from the median of the solves around it. */
export function residuals(sorted: readonly InsightSolve[]): Map<string, number> {
  const valid = sorted.filter((s) => s.penalty !== 'DNF');
  const times = valid.map(effectiveMs);
  const out = new Map<string, number>();
  valid.forEach((s, i) => {
    const near: number[] = [];
    for (let j = Math.max(0, i - NEIGHBOURS); j <= Math.min(valid.length - 1, i + NEIGHBOURS); j++)
      if (j !== i) near.push(times[j]!);
    out.set(s.id, near.length ? times[i]! - median(near) : 0);
  });
  return out;
}

function slices(solves: readonly InsightSolve[], size: number, keyOf: (s: InsightSolve) => number): Slice[] {
  const sorted = chronological(solves);
  const res = residuals(sorted);
  return Array.from({ length: size }, (_, key) => {
    const list = sorted.filter((s) => keyOf(s) === key);
    const valid = list.filter((s) => s.penalty !== 'DNF');
    return {
      key,
      count: list.length,
      mean: mean(valid.map(effectiveMs)),
      deltaMs: mean(valid.map((s) => res.get(s.id)!)),
      dnfRate: list.length ? (list.length - valid.length) / list.length : 0,
    };
  });
}

/** Six 4-hour bands: 0 = 00:00-04:00 ... 5 = 20:00-24:00. */
export const byTimeOfDay = (solves: readonly InsightSolve[], ctx: Pick<Ctx, 'tzOffsetMin'>): Slice[] =>
  slices(solves, HOUR_BANDS, (s) => Math.floor(shifted(s.finishedAt, ctx).getUTCHours() / BAND_HOURS));

/** Seven weekdays, 0 = Sunday. */
export const byWeekday = (solves: readonly InsightSolve[], ctx: Pick<Ctx, 'tzOffsetMin'>): Slice[] =>
  slices(solves, 7, (s) => shifted(s.finishedAt, ctx).getUTCDay());

export const bandLabel = (key: number): string =>
  `${String(key * BAND_HOURS).padStart(2, '0')}:00-${String((key + 1) * BAND_HOURS).padStart(2, '0')}:00`;

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
