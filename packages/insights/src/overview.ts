import { bestAverage, effectiveMs, mo, ao } from '@cube/timer';
import type { Ctx, InsightSolve } from './types.js';
import { chronological, dayIndex, mean, median, stdDev, validTimes } from './util.js';

export interface PersonalBest {
  label: string;
  /** NaN when there are too few solves. */
  ms: number;
  /** When the solve that completed it finished. */
  at: number | null;
}

export interface Overview {
  count: number;
  dnfCount: number;
  plus2Count: number;
  dnfRate: number;
  plus2Rate: number;
  /** Sum of the raw times of all solves (penalties are not time spent). */
  totalSolvingMs: number;
  firstAt: number | null;
  lastAt: number | null;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  mean: number;
  median: number;
  pbs: PersonalBest[];
}

const PB_SPECS = [
  { label: 'Single', n: 1, trim: 0 },
  mo(3),
  ao(5),
  ao(12),
  ao(50),
  ao(100),
];

/** Streaks of consecutive local days with at least one solve. */
export function streaks(days: readonly number[], today: number): { current: number; longest: number } {
  const uniq = [...new Set(days)].sort((a, b) => a - b);
  let longest = 0;
  let run = 0;
  uniq.forEach((d, i) => {
    run = i > 0 && d === uniq[i - 1]! + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  });
  // The streak is alive if you solved today or yesterday.
  const last = uniq.at(-1);
  return { current: last !== undefined && last >= today - 1 ? run : 0, longest };
}

export function overview(solves: readonly InsightSolve[], ctx: Ctx): Overview {
  const s = chronological(solves);
  const dnfCount = s.filter((x) => x.penalty === 'DNF').length;
  const plus2Count = s.filter((x) => x.penalty === '+2').length;
  const days = s.map((x) => dayIndex(x.finishedAt, ctx));
  const { current, longest } = streaks(days, dayIndex(ctx.now, ctx));
  const times = validTimes(s);
  const pbs = PB_SPECS.map((spec): PersonalBest => {
    if (spec.n === 1) {
      let best: InsightSolve | null = null;
      for (const x of s) if (x.penalty !== 'DNF' && (!best || effectiveMs(x) < effectiveMs(best))) best = x;
      return { label: spec.label, ms: best ? effectiveMs(best) : NaN, at: best?.finishedAt ?? null };
    }
    const b = bestAverage(s, spec.n, spec.trim);
    // A DNF average is not a personal best.
    return b && Number.isFinite(b.ms)
      ? { label: spec.label, ms: b.ms, at: s[b.endIndex]!.finishedAt }
      : { label: spec.label, ms: NaN, at: null };
  });
  return {
    count: s.length,
    dnfCount,
    plus2Count,
    dnfRate: s.length ? dnfCount / s.length : 0,
    plus2Rate: s.length ? plus2Count / s.length : 0,
    totalSolvingMs: s.reduce((t, x) => t + x.timeMs, 0),
    firstAt: s[0]?.finishedAt ?? null,
    lastAt: s.at(-1)?.finishedAt ?? null,
    activeDays: new Set(days).size,
    currentStreak: current,
    longestStreak: longest,
    mean: mean(times),
    median: median(times),
    pbs,
  };
}

export interface Consistency {
  n: number;
  stdDevMs: number;
  /** Standard deviation over the mean. */
  cv: number;
  /** Share of solves within +-10 % of the median. */
  within10: number;
}

/** Spread of the last `last` valid solves (default 100: consistency is about now, not history). */
export function consistency(solves: readonly InsightSolve[], last = 100): Consistency {
  const times = validTimes(chronological(solves)).slice(-last);
  const med = median(times);
  const sd = stdDev(times);
  return {
    n: times.length,
    stdDevMs: sd,
    cv: times.length ? sd / mean(times) : NaN,
    within10: times.length ? times.filter((t) => Math.abs(t - med) <= med * 0.1).length / times.length : NaN,
  };
}

