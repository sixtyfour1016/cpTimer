import type { InsightSolve, PhaseTimes } from './types.js';
import { DAY_MS, chronological, mean, median, theilSen } from './util.js';

export type PhaseKey = 'cross' | 'cross1' | 'f2l' | 'll' | 'oll' | 'pll';

export const PHASE_LABELS: Record<PhaseKey, string> = {
  cross: 'Cross',
  cross1: 'Cross + first pair',
  f2l: 'F2L',
  ll: 'Last layer',
  oll: 'OLL',
  pll: 'PLL',
};

const TIME_OF: Record<PhaseKey, (p: PhaseTimes) => number> = {
  cross: (p) => p.crossMs,
  cross1: (p) => p.crossPlusOneMs,
  f2l: (p) => p.f2lMs,
  ll: (p) => p.llMs,
  oll: (p) => p.ollMs,
  pll: (p) => p.pllMs,
};

export const PHASE_KEYS = Object.keys(TIME_OF) as PhaseKey[];

export interface PhaseSummary {
  /** Solves with phase times (reconstructed, not DNF). */
  n: number;
  /** Mean time in each phase. */
  meanMs: Record<PhaseKey, number>;
  /** Median over solves of the phase's share of that solve. F2L includes the cross. */
  share: Record<PhaseKey, number>;
  meanTotalMs: number;
  /** Median share of the solve spent in pauses (gaps between turns over 0.4 s); null when no solve has measured move times. */
  pauseShare: number | null;
  /** Median turns per second over the whole solve, ignoring solves above MAX_PLAUSIBLE_TPS; NaN if none are plausible. */
  tps: number;
  /** Change of each phase per 30 days (negative is faster), null with under 20 solves or 14 days. */
  msPerMonth: Record<PhaseKey, number | null>;
  /** Earliest and latest solve in the summary. */
  firstAt: number;
  lastAt: number;
}

export const MIN_PHASE_SOLVES = 20;

/** Reconstructions faster than this many turns per second are not credible (bad splits, merged moves). */
export const MAX_PLAUSIBLE_TPS = 20;

const tpsOf = (p: PhaseTimes): number => p.moveCount / (p.totalMs / 1000);

const usable = (s: InsightSolve): s is InsightSolve & { phases: PhaseTimes } =>
  s.penalty !== 'DNF' && s.phases !== undefined && s.phases.totalMs > 0;

function pauseShareOf(list: readonly { phases: PhaseTimes }[]): number | null {
  const shares = list.flatMap((s) => (s.phases.pauseMs === undefined ? [] : [s.phases.pauseMs / s.phases.totalMs]));
  return shares.length >= Math.min(MIN_PHASE_SOLVES, list.length) ? median(shares) : null;
}

/** Null when no solve has phase times. */
export function summarizePhases(solves: readonly InsightSolve[]): PhaseSummary | null {
  const list = chronological(solves).filter(usable);
  if (list.length === 0) return null;
  const rec = <T,>(f: (k: PhaseKey) => T) => Object.fromEntries(PHASE_KEYS.map((k) => [k, f(k)])) as Record<PhaseKey, T>;
  const spanDays = (list.at(-1)!.finishedAt - list[0]!.finishedAt) / DAY_MS;
  return {
    n: list.length,
    meanMs: rec((k) => mean(list.map((s) => TIME_OF[k](s.phases)))),
    share: rec((k) => median(list.map((s) => TIME_OF[k](s.phases) / s.phases.totalMs))),
    meanTotalMs: mean(list.map((s) => s.phases.totalMs)),
    pauseShare: pauseShareOf(list),
    tps: median(list.map((s) => tpsOf(s.phases)).filter((t) => t <= MAX_PLAUSIBLE_TPS)),
    msPerMonth: rec((k) => {
      if (list.length < MIN_PHASE_SOLVES || spanDays < 14) return null;
      const slope = theilSen(list.map((s) => ({ x: s.finishedAt, y: TIME_OF[k](s.phases) })));
      return slope === null ? null : slope * 30 * DAY_MS;
    }),
    firstAt: list[0]!.finishedAt,
    lastAt: list.at(-1)!.finishedAt,
  };
}
