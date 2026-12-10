/**
 * Drills: a setup that puts one case on the cube (with the rest of the last
 * layer randomised so the case is recognised by its pattern, not by habit),
 * a pure reducer that times recognition and execution from moves, and a
 * weighted pick of the next case.
 *
 * Setups are for the cross on the bottom in white (yellow last layer): they
 * start with z2, then use outer turns only.
 */
import type { Face, Move, MoveAmount, MoveFamily, TimedMove } from '@cube/contracts';
import {
  applyMove,
  applyMoves,
  CO,
  EO,
  EP,
  formatAlg,
  invertAlg,
  isRotation,
  isSolved,
  OLL_ALGS,
  parseAlg,
  PLL_ALGS,
  reframe,
  simplify,
  solvedState,
  stripRotations,
  type CubieState,
} from '@cube/engine';
import { pairViews, slotSolved } from './f2l.js';
import type { CaseDef, CaseSet } from './library.js';

/** Seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Wide turns and slices as an outer turn plus a rotation (r = L x, M = R L' x', ...). */
const EXPAND: Partial<Record<MoveFamily, string>> = {
  r: 'L x',
  l: "R x'",
  u: 'D y',
  d: "U y'",
  f: 'B z',
  b: "F z'",
  M: "R L' x'",
  E: "U D' y'",
  S: "F' B z",
};

/** The same cube state (up to a whole-cube rotation) using only outer turns. */
export function toOuterMoves(moves: readonly Move[]): Move[] {
  const expanded = moves.flatMap((m) => {
    const e = EXPAND[m.family];
    if (!e) return [m];
    const once = parseAlg(e);
    if (m.amount === 2) return [...once, ...once];
    return m.amount === 1 ? once : invertAlg(once);
  });
  return simplify(stripRotations(expanded));
}

/** The cross colour the drills use: white, which is the U centre in the WCA scheme. */
export const DRILL_CROSS: Face = 'U';

const pick = <T>(xs: readonly T[], random: () => number): T => xs[Math.floor(random() * xs.length)]!;
const auf = (random: () => number): Move[] => {
  const n = Math.floor(random() * 4);
  return n ? [{ family: 'U', amount: (n === 3 ? -1 : n) as MoveAmount }] : [];
};
const undo = (alg: string) => invertAlg(parseAlg(alg));

/**
 * The setup for a case, to apply from solved: z2, then outer turns. The
 * case's own algorithm (the user's, when given) solves it.
 */
export function drillSetup(def: CaseDef, random: () => number, alg: string = def.alg): string {
  const pllNoise = () => [...auf(random), ...undo(pick(Object.values(PLL_ALGS), random))];
  const noise: Move[] =
    def.set === 'pll' ? [] : def.set === 'oll' ? pllNoise() : [...undo(pick(OLL_ALGS, random)), ...pllNoise()];
  // Each part separately: a rotation inside the noise (the V-perm ends in y) must not move the case.
  const moves = simplify([...toOuterMoves(noise), ...auf(random), ...toOuterMoves(undo(alg)), ...auf(random)]);
  return `z2 ${formatAlg(moves)}`.trim();
}

/** The step the drill trains is done. */
export function drillDone(set: CaseSet, state: CubieState): boolean {
  if (set === 'pll') return isSolved(state);
  const view = reframe(state, { D: DRILL_CROSS })!;
  const cross = [4, 5, 6, 7].every((e) => view[EP + e] === e && view[EO + e] === 0);
  const f2l = cross && pairViews(state, DRILL_CROSS).every((p) => slotSolved(p.view));
  if (set === 'f2l') return f2l;
  return f2l && [0, 1, 2, 3].every((i) => view[CO + i] === 0 && view[EO + i] === 0);
}

export interface DrillState {
  set: CaseSet;
  phase: 'ready' | 'solving' | 'done';
  cube: CubieState;
  /** When the case was shown. */
  shownMs: number;
  startMs: number | null;
  /** Times relative to the first turn. */
  moves: TimedMove[];
}

export interface DrillResult {
  recognitionMs: number;
  executionMs: number;
  moves: TimedMove[];
  alg: string;
}

export function startDrill(set: CaseSet, setup: string, atMs: number): DrillState {
  return {
    set,
    phase: 'ready',
    cube: applyMoves(solvedState(), parseAlg(setup)),
    shownMs: atMs,
    startMs: null,
    moves: [],
  };
}

/** A turn: the first non-rotation starts the clock, reaching the goal stops it. */
export function stepDrill(s: DrillState, move: Move, atMs: number): { state: DrillState; result: DrillResult | null } {
  if (s.phase === 'done') return { state: s, result: null };
  const cube = applyMove(s.cube, move);
  if (s.phase === 'ready' && isRotation(move)) return { state: { ...s, cube }, result: null };
  const startMs = s.startMs ?? atMs;
  const moves = [...s.moves, { move, startMs: atMs - startMs, endMs: atMs - startMs, confidence: 1 }];
  if (!drillDone(s.set, cube)) return { state: { ...s, phase: 'solving', cube, startMs, moves }, result: null };
  return {
    state: { ...s, phase: 'done', cube, startMs, moves },
    result: {
      recognitionMs: startMs - s.shownMs,
      executionMs: atMs - startMs,
      moves,
      alg: formatAlg(moves.map((m) => m.move)),
    },
  };
}

/**
 * The next case to drill: weighted by weakness so weak cases come up more,
 * never the same case twice in a row when there is a choice.
 */
export function nextCase(
  pool: readonly CaseDef[],
  weight: (c: CaseDef) => number,
  random: () => number,
  previous?: string,
): CaseDef | null {
  const choices = pool.length > 1 ? pool.filter((c) => c.id !== previous) : pool;
  const weights = choices.map((c) => Math.max(0.05, weight(c)));
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < choices.length; i++) if ((r -= weights[i]!) < 0) return choices[i]!;
  return choices.at(-1) ?? null;
}
