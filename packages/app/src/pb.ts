/**
 * Personal bests set by the latest solve: compares the session's bests
 * before and after it, so editing an old solve never fires a celebration.
 */
import { bestAverage, effectiveMs, isDnf, type Result } from '@cube/timer';

/** Practice scrambles (PLL, easy cross, ...) are not comparable with WCA ones, so they never set or break a PB. */
export const countsForPersonalBest = (solve: { scrambleType?: string }): boolean =>
  solve.scrambleType === undefined || solve.scrambleType === 'wca';

export type PbKind = 'single' | 'ao5' | 'ao12';

export function newPersonalBests(before: readonly Result[], latest: Result): PbKind[] {
  // A first solve is trivially a "best": not worth a celebration.
  if (before.length === 0 || isDnf(latest)) return [];
  const after = [...before, latest];
  const pbs: PbKind[] = [];
  const bestSingle = Math.min(...before.map(effectiveMs));
  if (effectiveMs(latest) < bestSingle) pbs.push('single');
  for (const [kind, n] of [
    ['ao5', 5],
    ['ao12', 12],
  ] as const) {
    const previous = bestAverage(before, n);
    const now = bestAverage(after, n);
    if (previous && now && now.endIndex === after.length - 1 && now.ms < previous.ms) pbs.push(kind);
  }
  return pbs;
}
