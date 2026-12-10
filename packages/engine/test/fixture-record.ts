import type { SolveRecord, StepSplit, TimedMove } from '@cube/contracts';
import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, isRotation, isSolved, parseAlg, stripRotations } from '../src/index.js';

export interface FixtureSegment {
  step: string;
  pre?: string;
  alg: string;
  caseName?: string;
  pauseMs?: number;
}

export interface FixtureSolve {
  id: string;
  segments: FixtureSegment[];
}

const MOVE_MS = 100;
const MOVE_EVERY_MS = 125;

/**
 * Turn a hand-written solve into a SolveRecord plus the splits a human would
 * write down for it. The start state is the inverse of the solution, with
 * the solution's net rotation applied first so it is in the reference orientation.
 */
export function buildFixture(fx: FixtureSolve, method: 'CFOP' | 'Roux' | 'ZZ' = 'CFOP') {
  const moves: TimedMove[] = [];
  const expected: StepSplit[] = [];
  let t = 0;
  let prevEnd = 0;
  for (const seg of fx.segments) {
    t += seg.pauseMs ?? 500;
    const pre = parseAlg(seg.pre ?? '');
    const alg = parseAlg(seg.alg);
    let firstAlgStart: number | null = null;
    for (const [i, move] of [...pre, ...alg].entries()) {
      if (i === pre.length) firstAlgStart = t;
      moves.push({ move, startMs: t, endMs: t + MOVE_MS, confidence: 1 });
      t += MOVE_EVERY_MS;
    }
    const all = [...pre, ...alg];
    const startMs = prevEnd;
    const endMs = all.length ? moves[moves.length - 1]!.endMs : startMs;
    const recognitionMs = firstAlgStart === null ? endMs - startMs : firstAlgStart - startMs;
    const split: StepSplit = {
      method,
      step: seg.step,
      startMs,
      endMs,
      recognitionMs,
      executionMs: endMs - startMs - recognitionMs,
      moveCount: all.filter((m) => !isRotation(m)).length,
    };
    if (seg.caseName !== undefined) split.caseName = seg.caseName;
    expected.push(split);
    prevEnd = endMs;
  }
  const solution = moves.map((m) => m.move);
  const net = solution.filter(isRotation);
  const scrambleMoves = stripRotations([...net, ...invertAlg(solution)]);
  const startState = applyMoves(SOLVED_FACELETS, scrambleMoves);
  const endState = applyMoves(startState, solution);
  if (!isSolved(endState)) throw new Error(`fixture ${fx.id} does not solve`);
  const record: SolveRecord = {
    id: fx.id,
    source: 'manual',
    scramble: formatAlg(scrambleMoves),
    startState,
    moves,
    events: { timerStartMs: 0, firstTurnMs: moves[0]?.startMs ?? 0, timerStopMs: prevEnd },
    endState,
    solved: true,
  };
  return { record, expected };
}
