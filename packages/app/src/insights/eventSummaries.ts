/**
 * One line per event for the profile's events panel (chess.com's stats panel,
 * where each game type shows its rating, its change over the period and the
 * number of games): for a cuber, the current ao12, how it moved over the
 * period, the best single and the solve count.
 */
import { currentAverage, effectiveMs, type EventId, type Solve } from '@cube/timer';

export interface EventSummary {
  event: EventId;
  count: number;
  /** Best single in ms; Infinity when every solve is a DNF. */
  best: number;
  /** The ao12 of the latest 12 solves; NaN with fewer. */
  ao12: number;
  /** Current ao12 minus the ao12 at the start of the period (negative is faster); null when either is missing. */
  change: number | null;
  firstAt: number;
  lastAt: number;
}

export const PERIOD_MS = 90 * 24 * 3600 * 1000;

export function summariseEvents(
  byEvent: ReadonlyArray<{ event: EventId; solves: readonly Solve[] }>,
  now: number,
  periodMs = PERIOD_MS,
): EventSummary[] {
  const out: EventSummary[] = [];
  for (const { event, solves } of byEvent) {
    if (solves.length === 0) continue;
    const sorted = [...solves].sort((a, b) => a.finishedAt - b.finishedAt);
    const ao12 = currentAverage(sorted, 12);
    const before = sorted.filter((s) => s.finishedAt < now - periodMs);
    const then = currentAverage(before, 12);
    const change = Number.isFinite(ao12) && Number.isFinite(then) ? ao12 - then : null;
    out.push({
      event,
      count: sorted.length,
      best: Math.min(...sorted.map(effectiveMs)),
      ao12,
      change,
      firstAt: sorted[0]!.finishedAt,
      lastAt: sorted.at(-1)!.finishedAt,
    });
  }
  // Most recently practised first, as the events you care about now.
  return out.sort((a, b) => b.lastAt - a.lastAt);
}
