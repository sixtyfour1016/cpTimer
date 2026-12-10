import { effectiveMs } from '@cube/timer';
import type { Ctx, InsightSolve } from './types.js';

export const DAY_MS = 86_400_000;

/** Solves oldest first (a copy). */
export const chronological = (solves: readonly InsightSolve[]): InsightSolve[] =>
  [...solves].sort((a, b) => a.finishedAt - b.finishedAt || (a.id < b.id ? -1 : 1));

/** Finite effective times: no DNFs. */
export const validTimes = (solves: readonly InsightSolve[]): number[] =>
  solves.map(effectiveMs).filter(Number.isFinite);

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export const mean = (xs: readonly number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;

export function stdDev(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length);
}

/** Minutes east of UTC for a timestamp. */
export const offsetAt = (t: number, ctx: Pick<Ctx, 'tzOffsetMin'>): number =>
  ctx.tzOffsetMin ?? -new Date(t).getTimezoneOffset();

/** A timestamp shifted so the UTC getters read local time. */
export const shifted = (t: number, ctx: Pick<Ctx, 'tzOffsetMin'>): Date => new Date(t + offsetAt(t, ctx) * 60_000);

/** Whole days since 1970 on the local calendar. */
export const dayIndex = (t: number, ctx: Pick<Ctx, 'tzOffsetMin'>): number =>
  Math.floor((t + offsetAt(t, ctx) * 60_000) / DAY_MS);

/**
 * Theil-Sen slope: the median of all pairwise slopes, so a few wild points
 * (a bad day, a pop) cannot tilt it. Thins to at most `maxPoints` first.
 */
export function theilSen(points: readonly { x: number; y: number }[], maxPoints = 300): number | null {
  if (points.length < 2) return null;
  const step = Math.max(1, Math.ceil(points.length / maxPoints));
  const pts = points.filter((_, i) => i % step === 0);
  const slopes: number[] = [];
  for (let i = 0; i < pts.length; i++)
    for (let j = i + 1; j < pts.length; j++) {
      const dx = pts[j]!.x - pts[i]!.x;
      if (dx !== 0) slopes.push((pts[j]!.y - pts[i]!.y) / dx);
    }
  return slopes.length ? median(slopes) : null;
}

/** Seconds with one decimal below a minute, e.g. "0.8 s"; clock format from a minute up. */
export function seconds(ms: number): string {
  const s = Math.abs(ms) / 1000;
  return s >= 60 ? `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}` : `${s.toFixed(s < 10 ? 2 : 1)} s`;
}

export const percent = (x: number): string => `${Math.round(x * 100)}%`;

/** Share as a percentage; one decimal below 10% so a rare event does not read as "0%". */
export function percentFine(x: number): string {
  if (!Number.isFinite(x)) return '–';
  const p = x * 100;
  if (p === 0) return '0%';
  if (p < 10) return `${p < 0.05 ? '<0.1' : p.toFixed(1)}%`;
  return `${Math.round(p)}%`;
}

/**
 * Label for a faster/slower bar: an arrow in the direction the bar points and
 * the size in seconds, so there is no sign to misread (negative time = faster).
 */
export function deltaLabel(deltaMs: number): string {
  const s = (Math.abs(deltaMs) / 1000).toFixed(2);
  return deltaMs < 0 ? `↑${s}` : `↓${s}`;
}
