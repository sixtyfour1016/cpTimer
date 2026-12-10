/**
 * A timed result and its penalty.
 *
 * `timeMs` is always the raw time the timer measured. The penalty is stored
 * next to it rather than baked in, so changing a +2 back to OK (or a DNF back
 * to its time) never loses information.
 */

export type Penalty = 'OK' | '+2' | 'DNF';

export interface Result {
  /** Raw measured time in milliseconds, never including penalties. */
  timeMs: number;
  penalty: Penalty;
}

export const PLUS_TWO_MS = 2000;

/**
 * The time that counts for statistics: raw time plus 2 s for a +2, and
 * `Infinity` for a DNF so it sorts as the worst result without special cases.
 */
export function effectiveMs(result: Result): number {
  switch (result.penalty) {
    case 'OK':
      return result.timeMs;
    case '+2':
      return result.timeMs + PLUS_TWO_MS;
    case 'DNF':
      return Infinity;
  }
}

export const isDnf = (result: Result): boolean => result.penalty === 'DNF';

/**
 * Combines two penalties, as when an inspection +2 meets a solve +2 or DNF.
 * The worse penalty wins. WCA allows +4 (two +2s), which this type cannot
 * express; the timer records a single +2 and the user can edit it.
 */
export function worsePenalty(a: Penalty, b: Penalty): Penalty {
  const rank: Record<Penalty, number> = { OK: 0, '+2': 1, DNF: 2 };
  return rank[a] >= rank[b] ? a : b;
}
