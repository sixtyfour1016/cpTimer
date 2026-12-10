/**
 * Separates inspection from the solve. TimedMove times are ms from the timer
 * start, so moves made during inspection (rotations, sometimes turns) have
 * zero-length times at or before 0. They are not part of the solve: they only
 * set the cube's starting orientation, which the solve's notation builds on.
 */
import type { Move, TimedMove } from '@cube/contracts';
import { formatAlg } from '@cube/engine';

export interface PickupSplit {
  /** Moves made before the solve started, in order (apply these to the scramble first). */
  prefix: TimedMove[];
  /** The solve itself: starts at pickup. */
  moves: TimedMove[];
}

const ROTATIONS = new Set<string>(['x', 'y', 'z']);

/**
 * A leading move belongs to inspection when it ends before 0, or is an
 * instantaneous rotation at 0. A turn stamped exactly 0 is the first solve move.
 */
const isInspection = (m: TimedMove): boolean =>
  m.endMs < 0 || (m.endMs === 0 && m.startMs >= 0 && ROTATIONS.has(m.move.family));

export function splitAtPickup(moves: readonly TimedMove[]): PickupSplit {
  let n = 0;
  while (n < moves.length && isInspection(moves[n]!)) n++;
  return { prefix: moves.slice(0, n), moves: moves.slice(n) };
}

/** Notation of the inspection moves, to append to the scramble ('' when none). */
export function pickupPrefixAlg(prefix: readonly TimedMove[]): string {
  return formatAlg(prefix.map((m): Move => m.move));
}
