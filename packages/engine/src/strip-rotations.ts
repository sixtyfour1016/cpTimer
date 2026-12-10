import type { Move } from '@cube/contracts';
import { AMOUNTS, FAMILIES, invertState, moveState, multiply, solvedState, statesEqual, type CubieState } from './cubie.js';

const ROTATION_FAMILIES = new Set(['x', 'y', 'z']);

export const isRotation = (m: Move) => ROTATION_FAMILIES.has(m.family);

const ALL_MOVES: readonly { move: Move; state: CubieState }[] = FAMILIES.flatMap((family) =>
  AMOUNTS.map((amount) => ({ move: { family, amount }, state: moveState({ family, amount }) })),
);

/**
 * Rewrite a sequence so it contains no whole-cube rotations: every turn is
 * re-expressed in the frame the cube started in (`y R` -> `F`). The result
 * reaches the same state up to the net rotation, which is dropped.
 */
export function stripRotations(moves: readonly Move[]): Move[] {
  let rot = solvedState();
  const out: Move[] = [];
  for (const m of moves) {
    if (isRotation(m)) {
      rot = multiply(rot, moveState(m));
      continue;
    }
    const target = multiply(multiply(rot, moveState(m)), invertState(rot));
    const match = ALL_MOVES.find((c) => statesEqual(c.state, target));
    if (!match) throw new Error('stripRotations: no equivalent move');
    out.push(match.move);
  }
  return out;
}
