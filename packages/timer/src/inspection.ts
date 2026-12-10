/**
 * WCA inspection (regulations A3 and A4): 15 s to inspect, a +2 for starting
 * between 15 s and 17 s, and a DNF after 17 s. Judges call out at 8 s and
 * 12 s. All limits are configurable for people who practise differently.
 */
import type { Penalty } from './result.js';

export interface InspectionRules {
  /** Starting at or after this incurs a +2. */
  limitMs: number;
  /** Starting at or after this is a DNF. */
  dnfAfterMs: number;
  /** Elapsed times at which to announce a callout, in order. */
  calloutsMs: readonly number[];
}

export const WCA_INSPECTION: InspectionRules = {
  limitMs: 15_000,
  dnfAfterMs: 17_000,
  calloutsMs: [8_000, 12_000],
};

/** The penalty for starting the solve `elapsedMs` after inspection began. */
export function inspectionPenalty(elapsedMs: number, rules: InspectionRules = WCA_INSPECTION): Penalty {
  if (elapsedMs < rules.limitMs) return 'OK';
  if (elapsedMs < rules.dnfAfterMs) return '+2';
  return 'DNF';
}

/**
 * The callouts crossed between two moments, so a caller that polls on a timer
 * announces each one exactly once however irregular its ticks are.
 */
export function calloutsBetween(fromMs: number, toMs: number, rules: InspectionRules = WCA_INSPECTION): number[] {
  return rules.calloutsMs.filter((c) => c > fromMs && c <= toMs);
}
