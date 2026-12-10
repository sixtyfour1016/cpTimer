/**
 * Turns a target cubie state into a scramble: converts it to a cubing.js
 * pattern, solves it with cubing.js's search (which runs in its own worker)
 * and inverts the solution.
 */
import { KPattern } from 'cubing/kpuzzle';
import { cube3x3x3 } from 'cubing/puzzles';
import { experimentalSolve3x3x3IgnoringCenters } from 'cubing/search';
import { CO, CP, EO, EP, applyMoves, formatAlg, invertAlg, parseAlg, solvedState, statesEqual, type CubieState } from '@cube/engine';

/**
 * Engine position index to cubing.js position index. Found by matching the
 * six face turns of both models; the orientations agree under the same map
 * (checked by the converter's test against random move sequences).
 */
export const CORNER_MAP = [0, 3, 2, 1, 4, 5, 6, 7] as const;
export const EDGE_MAP = [1, 0, 3, 2, 5, 4, 7, 6, 8, 9, 11, 10] as const;

/** The cubing.js pattern data for an engine state (centres solved). */
export function toPatternData(s: CubieState): {
  CORNERS: { pieces: number[]; orientation: number[] };
  EDGES: { pieces: number[]; orientation: number[] };
} {
  const corners = { pieces: Array<number>(8).fill(0), orientation: Array<number>(8).fill(0) };
  const edges = { pieces: Array<number>(12).fill(0), orientation: Array<number>(12).fill(0) };
  for (let i = 0; i < 8; i++) {
    corners.pieces[CORNER_MAP[i]!] = CORNER_MAP[s[CP + i]!]!;
    corners.orientation[CORNER_MAP[i]!] = s[CO + i]!;
  }
  for (let i = 0; i < 12; i++) {
    edges.pieces[EDGE_MAP[i]!] = EDGE_MAP[s[EP + i]!]!;
    edges.orientation[EDGE_MAP[i]!] = s[EO + i]!;
  }
  return { CORNERS: corners, EDGES: edges };
}

const FACE_MOVE = /^[URFDLB][2']?$/;

/** A scramble string (face turns only) that takes a solved cube to `target`. */
export async function scrambleFor(target: CubieState): Promise<string> {
  const kpuzzle = await cube3x3x3.kpuzzle();
  const data = toPatternData(target);
  const pattern = new KPattern(kpuzzle, {
    ...data,
    CENTERS: { pieces: [0, 1, 2, 3, 4, 5], orientation: [0, 0, 0, 0, 0, 0] },
  });
  const solution = await experimentalSolve3x3x3IgnoringCenters(pattern);
  const moves = parseAlg(solution.toString());
  const scramble = formatAlg(invertAlg(moves));
  const tokens = scramble.split(' ').filter(Boolean);
  if (tokens.length === 0 || !tokens.every((t) => FACE_MOVE.test(t))) {
    throw new Error(`unexpected solver output: ${scramble}`);
  }
  // Safety net: the scramble must really reach the target.
  if (!statesEqual(applyMoves(solvedState(), parseAlg(scramble)), target)) {
    throw new Error('solver output does not reach the target state');
  }
  return scramble;
}
