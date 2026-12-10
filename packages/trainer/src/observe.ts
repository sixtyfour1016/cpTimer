/**
 * What a solve says about each case: for every F2L pair, OLL and PLL in a
 * CFOP solve, the case that came up, how long it took to recognise and to
 * execute, the moves the solver actually made, and whether it was done in
 * two looks. This is how the trainer learns which algorithms you use.
 */
import type { Face, SolveRecord, StepSplit, TimedMove } from '@cube/contracts';
import {
  applyMove,
  classifyOll,
  classifyPll,
  formatAlg,
  fromFacelets,
  reframe,
  type CubieState,
} from '@cube/engine';
import { f2lKey, pairViews, slotSolved } from './f2l.js';
import { caseById, type CaseSet } from './library.js';
import { outerTurns } from './metric.js';

export interface CaseObservation {
  caseId: string;
  set: CaseSet;
  /** NaN when the solve's move times are not real (an archive reconstruction). */
  recognitionMs: number;
  executionMs: number;
  /** Outer turns made (see metric.ts). */
  moveCount: number;
  /** The moves made, without the U turns and rotations that only line the case up (and, last layer, the AUF after). */
  alg: string;
  /** Solved in two looks (EOLL then OCLL, or CPLL then EPLL): the 1-look algorithm is not known. */
  twoLook: boolean;
}

/**
 * A pause this long between the two halves of an OLL or PLL means two looks.
 * The halves alone prove nothing: many 1-look algorithms pass through the
 * edges-oriented (or corners-permuted) state on the way.
 */
export const TWO_LOOK_PAUSE_MS = 200;

export interface ObserveOptions {
  /** Whether move times are real. Untimed solves give cases and algs, but no times and no two-look calls. */
  timed?: boolean;
}

const LOOKS: Record<string, { set: 'oll' | 'pll'; second: string }> = {
  eoll: { set: 'oll', second: 'ocll' },
  cpll: { set: 'pll', second: 'epll' },
};

export function observeCases(
  record: SolveRecord,
  splits: readonly StepSplit[],
  { timed = true }: ObserveOptions = {},
): CaseObservation[] {
  const cross = splits.find((s) => s.step === 'cross')?.caseName as Face | undefined;
  if (!cross) return [];
  const states: CubieState[] = [fromFacelets(record.startState)];
  for (const m of record.moves) states.push(applyMove(states.at(-1)!, m.move));

  // Move index where each step ends: its last move is the last one ending by the split's end.
  const ends: number[] = [];
  let at = 0;
  for (const s of splits) {
    while (at < record.moves.length && record.moves[at]!.endMs <= s.endMs) at++;
    ends.push(at);
  }
  const range = (i: number) => ({ from: i === 0 ? 0 : ends[i - 1]!, to: ends[i]! });

  const out: CaseObservation[] = [];
  const push = (caseId: string, set: CaseSet, moves: readonly TimedMove[], timing: StepSplit[], twoLook: boolean) => {
    if (!caseById(caseId)) return;
    const core = trimSetup(moves.map((m) => m.move), set !== 'f2l');
    out.push({
      caseId,
      set,
      recognitionMs: timed ? timing.reduce((n, s) => n + s.recognitionMs, 0) : NaN,
      executionMs: timed ? timing.reduce((n, s) => n + s.executionMs, 0) : NaN,
      moveCount: outerTurns(core),
      alg: formatAlg(core),
      twoLook,
    });
  };

  splits.forEach((split, i) => {
    const { from, to } = range(i);
    const moves = record.moves.slice(from, to);
    if (split.step.startsWith('f2l-')) {
      // The pair is the slot that this step solved, seen with that slot at front-right.
      const before = pairViews(states[from]!, cross);
      const after = pairViews(states[to]!, cross);
      const k = before.findIndex((b, j) => !slotSolved(b.view) && slotSolved(after[j]!.view));
      if (k >= 0) push(`f2l-${f2lKey(before[k]!.view)}`, 'f2l', moves, [split], false);
    } else if (split.step === 'oll' || split.step === 'pll') {
      const id = llCase(split.step, states[from]!, cross);
      if (id) push(id, split.step, moves, [split], false);
    } else if (LOOKS[split.step]) {
      const { set, second } = LOOKS[split.step]!;
      const next = splits[i + 1];
      const id = llCase(set, states[from]!, cross);
      if (!id) return;
      const paired = next?.step === second;
      const end = paired ? range(i + 1).to : to;
      // Split by a pause: two looks. Without one: a 1-look algorithm through the halfway state.
      const twoLook = timed && (!paired || next.recognitionMs >= TWO_LOOK_PAUSE_MS);
      push(id, set, record.moves.slice(from, end), paired ? [split, next] : [split], twoLook);
    }
  });
  return out;
}

/** OLL or PLL case id of a state with F2L solved, or null for a skip. */
function llCase(set: 'oll' | 'pll', state: CubieState, cross: Face): string | null {
  const view = reframe(state, { D: cross })!;
  if (set === 'oll') {
    const n = classifyOll(view);
    return n ? `oll-${n}` : null;
  }
  const name = classifyPll(view);
  return name && name !== 'solved' ? `pll-${name}` : null;
}

/**
 * Drops leading U turns and rotations: they line the case up, they are not the
 * algorithm. With `trailing`, also the U turns after it (the last layer's AUF).
 */
function trimSetup<T extends { family: string }>(moves: readonly T[], trailing: boolean): T[] {
  const setup = (m: T) => /^[Uyxz]$/.test(m.family);
  let i = 0;
  while (i < moves.length && setup(moves[i]!)) i++;
  let j = moves.length;
  while (trailing && j > i && moves[j - 1]!.family === 'U') j--;
  return moves.slice(i, j);
}
