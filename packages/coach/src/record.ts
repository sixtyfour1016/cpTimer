/** Builds the contract SolveRecord from a timer solve that has a reconstruction. */
import type { SolveRecord, SolveSource } from '@cube/contracts';
import { applyMoves, isSolved } from '@cube/engine';
import { scrambledFacelets, type Reconstruction, type Solve } from '@cube/timer';
import { splitAtPickup } from './pickup.js';

const SOURCE: Record<Reconstruction['source'], SolveSource> = {
  virtual: 'manual',
  smartcube: 'smartcube',
  video: 'video',
  archive: 'manual',
};

export function toSolveRecord(solve: Solve & { reconstruction: Reconstruction }): SolveRecord {
  // Inspection moves only set the orientation at pickup: fold them into the
  // start state so the solve (steps, move counts, TPS) covers pickup onwards.
  const { prefix, moves } = splitAtPickup(solve.reconstruction.moves);
  const startState = applyMoves(
    scrambledFacelets(solve.scramble),
    prefix.map((m) => m.move),
  );
  const endState = applyMoves(
    startState,
    moves.map((m) => m.move),
  );
  return {
    id: solve.id,
    source: SOURCE[solve.reconstruction.source],
    scramble: solve.scramble,
    startState,
    moves,
    events: {
      timerStartMs: 0,
      timerStopMs: solve.timeMs,
      firstTurnMs: moves[0]?.startMs,
      lastTurnMs: moves.at(-1)?.endMs,
    },
    endState,
    solved: isSolved(endState),
  };
}
