/**
 * How many turns a sequence takes, counted the same way for what you turned
 * and for the reference algorithm: outer turns, where a slice (M, E, S) is
 * two and a rotation is none. Counting M as one would make an M-slice
 * U-perm look shorter than the equally fast R U' R U R U... version.
 */
import type { Move } from '@cube/contracts';
import { isRotation, parseAlg } from '@cube/engine';

const SLICES = new Set(['M', 'E', 'S']);

export const outerTurns = (moves: readonly Move[]): number =>
  moves.reduce((n, m) => n + (isRotation(m) ? 0 : SLICES.has(m.family) ? 2 : 1), 0);

/** Outer turns in an algorithm, or NaN if it does not parse. */
export function turnCount(alg: string): number {
  try {
    return outerTurns(parseAlg(alg));
  } catch {
    return NaN;
  }
}
