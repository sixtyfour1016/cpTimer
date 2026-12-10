/**
 * @cube/engine: cube state, notation, simulation and method step detection.
 *
 * Facelet strings (contracts) are the exchange format; `CubieState` is the
 * fast internal representation. `applyMove`, `applyMoves` and `isSolved`
 * accept either and return the same kind they were given.
 */
import type { Engine, FaceletString, Move } from '@cube/contracts';
import {
  applyMoveCubie,
  applyMovesCubie,
  fromFacelets,
  isSolvedCubie,
  toFacelets,
  type CubieState,
} from './cubie.js';
import { formatAlg, parseAlg } from './notation.js';
import { segment } from './segment.js';

export {
  CO,
  CP,
  CT,
  EO,
  EP,
  STATE_LENGTH,
  ROTATIONS,
  applyMoveInto,
  fromFacelets,
  invertState,
  moveState,
  multiply,
  orientationOf,
  recolour,
  reframe,
  solvedState,
  statesEqual,
  toFacelets,
  type CubieState,
  type Orientation,
  type Rotation,
} from './cubie.js';
export { CORNER_FACELETS, CORNER_NAMES, EDGE_FACELETS, EDGE_NAMES, faceletPermutation } from './geometry.js';
export { formatAlg, formatMove, invertAlg, invertMove, parseAlg, simplify } from './notation.js';
export { isRotation, stripRotations } from './strip-rotations.js';
export { classifyOll, classifyPll, OLL_ALGS, PLL_ALGS } from './cases.js';
export { segment } from './segment.js';

export function applyMove(state: CubieState, move: Move): CubieState;
export function applyMove(state: FaceletString, move: Move): FaceletString;
export function applyMove(state: CubieState | FaceletString, move: Move): CubieState | FaceletString {
  if (typeof state === 'string') return toFacelets(applyMoveCubie(fromFacelets(state), move));
  return applyMoveCubie(state, move);
}

export function applyMoves(state: CubieState, moves: readonly Move[]): CubieState;
export function applyMoves(state: FaceletString, moves: readonly Move[]): FaceletString;
export function applyMoves(state: CubieState | FaceletString, moves: readonly Move[]): CubieState | FaceletString {
  if (typeof state === 'string') return toFacelets(applyMovesCubie(fromFacelets(state), moves));
  return applyMovesCubie(state, moves);
}

/** Solved in any whole-cube orientation. */
export function isSolved(state: CubieState | FaceletString): boolean {
  if (typeof state === 'string') {
    if (state.length !== 54) return false;
    for (let f = 0; f < 6; f++) {
      const c = state[f * 9 + 4];
      for (let i = 0; i < 9; i++) if (state[f * 9 + i] !== c) return false;
    }
    return true;
  }
  return isSolvedCubie(state);
}

/** The contract surface, for consumers that want an `Engine` object. */
export const engine: Engine = {
  parseAlg,
  formatAlg,
  applyMoves: (state, moves) => applyMoves(state, moves),
  isSolved: (state) => isSolved(state),
  segment,
};
