/** Inputs and outputs of the insights package. Everything is plain data. */
import type { Penalty } from '@cube/timer';

/**
 * Phase times of one solve that has moves, all in ms from the timer start.
 * The app fills it from the coach's analysis (see packages/app/src/insights/phases.ts).
 */
export interface PhaseTimes {
  totalMs: number;
  /** Cross or xcross, from the start. */
  crossMs: number;
  /** The cross plus the first pair after it (the cross alone when there is no pair step). */
  crossPlusOneMs: number;
  /** From the start to the end of the last F2L pair (the cross is included, as in the reference data). */
  f2lMs: number;
  /** Everything after F2L: OLL, PLL and AUF. */
  llMs: number;
  ollMs: number;
  /** PLL and the AUF after it. */
  pllMs: number;
  /**
   * Time in gaps between turns that are long enough to count as pauses. Leave out when the
   * move times are modelled rather than measured (archive reconstructions only know their splits).
   */
  pauseMs?: number;
  /** Turns, not counting cube rotations. */
  moveCount: number;
}

export interface InsightSolve {
  id: string;
  timeMs: number;
  penalty: Penalty;
  /** Epoch ms. */
  finishedAt: number;
  phases?: PhaseTimes;
}

export interface Ctx {
  /** "Now", epoch ms: needed for streaks. */
  now: number;
  /** Minutes east of UTC used to cut days, hours and weekdays. Default: the device's own zone at each timestamp. */
  tzOffsetMin?: number;
}

export type Tone = 'strength' | 'weakness' | 'info';

export interface WrittenInsight {
  /** Stable id of the rule, for keys and tests. */
  id: string;
  tone: Tone;
  title: string;
  detail: string;
}
