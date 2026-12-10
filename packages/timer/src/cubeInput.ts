/**
 * Timing from a stream of moves (a smart cube or the virtual cube) instead
 * of a key: the solve starts at the first turn after the cube reaches the
 * scrambled state and stops the moment the cube is solved.
 *
 * Like the key timer it is a pure reducer: every event carries its own
 * timestamp. It also guides scrambling a physical cube: `remaining` is the
 * rest of the scramble, and a wrong turn puts its inverse at the front, so
 * the guide always shows exactly what to do next (as csTimer does).
 *
 *   scrambling --cube reaches scrambled state--> ready (inspection runs)
 *   ready --first turn--> solving --cube solved--> done (+ finished)
 *
 * A cube that scrambles itself (the virtual cube) with inspection on waits
 * in `scrambled`, ignoring turns, until the solver starts inspection, so a
 * new scramble never starts the clock while nobody is looking.
 */
import { SOLVED_FACELETS, type FaceletString, type Move, type TimedMove } from '@cube/contracts';
import {
  applyMove,
  invertMove,
  isRotation,
  isSolved,
  parseAlg,
  solvedState,
  statesEqual,
  applyMoves,
  type CubieState,
} from '@cube/engine';
import { inspectionPenalty, type InspectionRules } from './inspection.js';
import type { Result } from './result.js';

export type CubePhase = 'scrambling' | 'scrambled' | 'ready' | 'solving' | 'done';

export interface CubeInputState {
  phase: CubePhase;
  /** The puzzle as it is now. */
  cube: CubieState;
  /** The scrambled state the solve must start from. */
  target: CubieState;
  /** What is left to turn to reach the target, while scrambling. */
  remaining: Move[];
  inspectionStartMs: number | null;
  startMs: number | null;
  /** Moves of the solve so far, times relative to startMs. */
  moves: TimedMove[];
}

export interface CubeFinished {
  result: Result;
  moves: TimedMove[];
  inspectionMs: number | null;
}

export type CubeInputEvent =
  /** A new scramble. `applied` means the cube already shows it (the virtual cube scrambles itself). */
  | { type: 'scramble'; scramble: string; applied: boolean; atMs: number }
  | { type: 'move'; move: Move; atMs: number }
  /** The physical cube was reset to solved (e.g. after reconnecting). */
  | { type: 'resetToSolved'; atMs: number }
  /** The solver is ready: starts inspection from `scrambled`. */
  | { type: 'startInspection'; atMs: number };

export interface CubeInputConfig {
  inspection: InspectionRules | null;
}

export const initialCubeInput = (): CubeInputState => {
  const solved = solvedState();
  return {
    phase: 'done',
    cube: solved,
    target: solved,
    remaining: [],
    inspectionStartMs: null,
    startMs: null,
    moves: [],
  };
};

export function stepCubeInput(
  s: CubeInputState,
  e: CubeInputEvent,
  config: CubeInputConfig,
): { state: CubeInputState; finished: CubeFinished | null } {
  const none = (state: CubeInputState) => ({ state, finished: null });

  switch (e.type) {
    case 'scramble': {
      const scrambleMoves = parseAlg(e.scramble);
      const target = applyMoves(solvedState(), scrambleMoves);
      if (e.applied) {
        const scrambled = { ...s, cube: target, target, remaining: [] };
        return none(
          config.inspection
            ? { ...scrambled, phase: 'scrambled', inspectionStartMs: null, startMs: null, moves: [] }
            : ready(scrambled, e.atMs, config),
        );
      }
      return none(
        guide(
          { ...s, phase: 'scrambling', target, remaining: scrambleMoves, startMs: null, moves: [] },
          e.atMs,
          config,
        ),
      );
    }

    case 'startInspection':
      return none(s.phase === 'scrambled' ? ready(s, e.atMs, config) : s);

    case 'resetToSolved':
      return none(
        guide({ ...s, cube: solvedState(), remaining: s.phase === 'scrambling' ? s.remaining : [] }, e.atMs, config),
      );

    case 'move': {
      if (s.phase === 'scrambled') return none(s);
      const cube = applyMove(s.cube, e.move);
      switch (s.phase) {
        case 'scrambling':
          return none(guide({ ...s, cube, remaining: consume(s.remaining, e.move) }, e.atMs, config));
        case 'done':
          return none({ ...s, cube });
        case 'ready': {
          if (isRotation(e.move)) return none({ ...s, cube });
          const startMs = e.atMs;
          return none({ ...s, phase: 'solving', cube, startMs, moves: [timed(e.move, 0)] });
        }
        case 'solving': {
          const moves = [...s.moves, timed(e.move, e.atMs - s.startMs!)];
          if (!isSolved(cube)) return none({ ...s, cube, moves });
          const timeMs = e.atMs - s.startMs!;
          const inspectionMs = s.inspectionStartMs === null ? null : s.startMs! - s.inspectionStartMs;
          const penalty =
            inspectionMs === null || !config.inspection ? 'OK' : inspectionPenalty(inspectionMs, config.inspection);
          return {
            state: { ...s, phase: 'done', cube, moves },
            finished: { result: { timeMs, penalty }, moves, inspectionMs },
          };
        }
      }
    }
  }
}

/** Moves to ready as soon as the cube matches the scrambled state. */
function guide(s: CubeInputState, atMs: number, config: CubeInputConfig): CubeInputState {
  return statesEqual(s.cube, s.target) ? ready({ ...s, remaining: [] }, atMs, config) : s;
}

function ready(s: CubeInputState, atMs: number, config: CubeInputConfig): CubeInputState {
  return { ...s, phase: 'ready', inspectionStartMs: config.inspection ? atMs : null, startMs: null, moves: [] };
}

/**
 * Updates the rest of the scramble after a turn: the expected turn is
 * consumed, a quarter of an expected half turn leaves the other quarter,
 * and anything else must be undone first.
 */
export function consume(remaining: readonly Move[], move: Move): Move[] {
  const [next, ...rest] = remaining;
  if (next && next.family === move.family) {
    if (next.amount === move.amount) return rest;
    if (next.amount === 2) return [{ family: move.family, amount: move.amount }, ...rest];
    if (move.amount === 2) return [{ family: move.family, amount: next.amount === 1 ? -1 : 1 }, ...rest];
    // The opposite quarter of what was asked: now two quarters away.
    return [{ family: move.family, amount: 2 }, ...rest];
  }
  return [invertMove(move), ...remaining];
}

const timed = (move: Move, atMs: number): TimedMove => ({ move, startMs: atMs, endMs: atMs, confidence: 1 });

/** The scrambled start state as a facelet string, for building a SolveRecord. */
export const scrambledFacelets = (scramble: string): FaceletString => applyMoves(SOLVED_FACELETS, parseAlg(scramble));
