/** Turns the coach's analysis of a solve with moves into the phase times the insights package uses. */
import { analyse, toSolveRecord, type SolveAnalysis } from '@cube/coach';
import type { InsightSolve, PhaseTimes } from '@cube/insights';
import type { SolveRow } from '../data/db.js';

const CROSS = ['cross', 'xcross', 'xxcross', 'xxxcross'];

/**
 * `measured` is false for archive reconstructions: they only know their step splits, the
 * move times in between are modelled, so pauses would be an artefact and are left out.
 * Null when the solve is not a clean CFOP solve (no cross or no last layer found).
 */
export function phaseTimesOf(a: SolveAnalysis, measured: boolean): PhaseTimes | null {
  const { splits, totalMs } = a;
  const cross = splits.find((s) => CROSS.includes(s.step));
  const pairs = splits.filter((s) => s.step.startsWith('f2l-'));
  const oll = splits.filter((s) => s.step === 'oll');
  const pll = splits.filter((s) => s.step === 'pll' || s.step === 'auf');
  if (!cross || totalMs <= 0 || (oll.length === 0 && pll.length === 0)) return null;
  const f2lEnd = Math.min(totalMs, Math.max(cross.endMs, ...pairs.map((p) => p.endMs)));
  const dur = (xs: typeof splits) => xs.reduce((n, s) => n + (s.endMs - s.startMs), 0);
  return {
    totalMs,
    crossMs: cross.endMs,
    crossPlusOneMs: Math.min(totalMs, pairs[0]?.endMs ?? cross.endMs),
    f2lMs: f2lEnd,
    llMs: totalMs - f2lEnd,
    ollMs: dur(oll),
    pllMs: dur(pll),
    ...(measured && { pauseMs: a.pauses.reduce((n, p) => n + p.durationMs, 0) }),
    moveCount: a.moveCount,
  };
}

/** One solve as insights input; `phases` only when it has moves that analyse cleanly. */
export function toInsightSolve(s: SolveRow, withPhases: boolean): InsightSolve {
  const base: InsightSolve = { id: s.id, timeMs: s.timeMs, penalty: s.penalty, finishedAt: s.finishedAt };
  if (!withPhases || !s.reconstruction) return base;
  try {
    const phases = phaseTimesOf(
      analyse(toSolveRecord({ ...s, reconstruction: s.reconstruction })),
      s.reconstruction.source !== 'archive',
    );
    return phases ? { ...base, phases } : base;
  } catch {
    return base; // moves that do not parse or solve: no phases for this one
  }
}
