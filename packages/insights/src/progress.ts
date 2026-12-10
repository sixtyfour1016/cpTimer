import { effectiveMs, rollingAverages } from '@cube/timer';
import type { Ctx, InsightSolve } from './types.js';
import { DAY_MS, chronological, mean, median, offsetAt, shifted, theilSen, validTimes } from './util.js';

export type Granularity = 'day' | 'week' | 'month';

export interface Bucket {
  /** Start of the bucket on the local calendar, epoch ms. Weeks start on Monday. */
  startAt: number;
  count: number;
  /** Over the bucket's solves that are not DNF; NaN if there are none. */
  mean: number;
  median: number;
  best: number;
}

/** Start of the local day / Monday week / month containing `t`, as an epoch time. */
export function bucketStart(t: number, g: Granularity, ctx: Pick<Ctx, 'tzOffsetMin'>): number {
  const d = shifted(t, ctx);
  let local: number;
  if (g === 'day') local = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  else if (g === 'week') {
    const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    local = day - ((d.getUTCDay() + 6) % 7) * DAY_MS;
  } else local = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return local - offsetAt(t, ctx) * 60_000;
}

/** Counts and typical times per day, week or month; empty buckets are left out. */
export function buckets(solves: readonly InsightSolve[], g: Granularity, ctx: Pick<Ctx, 'tzOffsetMin'>): Bucket[] {
  const groups = new Map<number, InsightSolve[]>();
  for (const s of chronological(solves)) {
    const k = bucketStart(s.finishedAt, g, ctx);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
  }
  return [...groups]
    .sort((a, b) => a[0] - b[0])
    .map(([startAt, list]) => {
      const t = validTimes(list);
      return {
        startAt,
        count: list.length,
        mean: mean(t),
        median: median(t),
        best: t.length ? Math.min(...t) : NaN,
      };
    });
}

export interface TrendPoint {
  /** 1-based solve number. */
  index: number;
  at: number;
  ms: number;
}

export interface Trend {
  /** The window of the rolling average: 12, 50 or 100 depending on how many solves there are. */
  n: number;
  points: TrendPoint[];
}

/** Rolling trimmed average (ao100 once there are 200 solves), at most `maxPoints` points. */
export function rollingTrend(solves: readonly InsightSolve[], maxPoints = 240): Trend {
  const s = chronological(solves);
  const n = s.length >= 200 ? 100 : s.length >= 60 ? 50 : 12;
  if (s.length < n) return { n, points: [] };
  const roll = rollingAverages(s, n);
  const all: TrendPoint[] = [];
  roll.forEach((ms, i) => {
    if (Number.isFinite(ms)) all.push({ index: i + 1, at: s[i]!.finishedAt, ms });
  });
  const step = Math.max(1, Math.ceil(all.length / maxPoints));
  const points = all.filter((_, i) => i % step === 0 || i === all.length - 1);
  return { n, points };
}

export interface Improvement {
  /** Solves the fit used. */
  n: number;
  spanDays: number;
  /** Change in typical time per 30 days; negative is faster. */
  msPerMonth: number;
  /** Change per 100 solves; negative is faster. */
  msPer100: number;
}

export const MIN_IMPROVEMENT_SOLVES = 30;
export const MIN_IMPROVEMENT_DAYS = 21;

/**
 * How fast the times change, from a Theil-Sen fit (robust to bad solves)
 * over the last `windowDays` of solving (default: everything, so it matches the plotted chart and does not
 * change with the clock), or all of it if the window is too thin.
 * Null when there are fewer than 30 solves or they span under 21 days.
 */
export function improvement(solves: readonly InsightSolve[], now: number, windowDays = Infinity): Improvement | null {
  const all = chronological(solves).filter((s) => s.penalty !== 'DNF');
  const recent = all.filter((s) => s.finishedAt >= now - windowDays * DAY_MS);
  const use = recent.length >= MIN_IMPROVEMENT_SOLVES && spanOf(recent) >= MIN_IMPROVEMENT_DAYS ? recent : all;
  if (use.length < MIN_IMPROVEMENT_SOLVES || spanOf(use) < MIN_IMPROVEMENT_DAYS) return null;
  const perMs = theilSen(use.map((s) => ({ x: s.finishedAt, y: effectiveMs(s) })));
  const perIndex = theilSen(use.map((s, i) => ({ x: i, y: effectiveMs(s) })));
  if (perMs === null || perIndex === null) return null;
  return { n: use.length, spanDays: spanOf(use), msPerMonth: perMs * 30 * DAY_MS, msPer100: perIndex * 100 };
}

const spanOf = (s: readonly InsightSolve[]): number =>
  s.length ? (s.at(-1)!.finishedAt - s[0]!.finishedAt) / DAY_MS : 0;
