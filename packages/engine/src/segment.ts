/**
 * Method step detection from cube state after every move.
 *
 * Every state is examined in a "view": the cube turned so the step's
 * reference face (e.g. the cross colour) is down, then recoloured so the
 * centres read as solved. Pieces are then checked against fixed positions.
 *
 * Conventions:
 * - Steps start where the previous one ended (the first at the timer start,
 *   else the first turn) and end at the end of the move that completes them.
 * - `moveCount` counts every turn except whole-cube rotations.
 * - Recognition ends at the first turn that is not a rotation and, for
 *   last-layer steps (OLL, PLL, their 2-look parts, CMLL, ZZ LL), not an
 *   adjustment of the last layer (pre-AUF).
 * - Roux blocks are checked relative to the L/R centres only: the M slice
 *   is free, so a block that needs only an L or R turn to line up counts.
 * - CFOP 2-look stages replace the step they split: `eoll` + `ocll` instead
 *   of `oll`, `cpll` + `epll` instead of `pll`. A skipped step is reported
 *   with zero moves; the final `auf` only when one is needed.
 * - F2L pairs are named by the slot they go into, as seen in the cube's
 *   current orientation with the cross down.
 * - If the solve stops early, only completed steps are returned.
 */
import type { Face, Method, SolveRecord, StepSplit, TimedMove } from '@cube/contracts';
import { FACES } from '@cube/contracts';
import {
  applyMoveCubie,
  CO,
  CP,
  CT,
  EO,
  EP,
  fromFacelets,
  isSolvedCubie,
  moveState,
  multiply,
  recolour,
  reframe,
  ROTATIONS,
  statesEqual,
  type CubieState,
} from './cubie.js';
import { classifyCornerPerm, classifyEdgeOrientation, classifyOll, classifyPll } from './cases.js';
import { isRotation } from './strip-rotations.js';

interface Milestone {
  step: string;
  /** Number of moves applied when the step is complete (index into states). */
  at: number;
  caseName?: string;
  /** Last-layer step: pre-AUF turns count as recognition. */
  ll?: boolean;
}

// ------------------------------------------------------------ predicates

const cornerOk = (s: CubieState, i: number) => s[CP + i] === i && s[CO + i] === 0;
const edgeOk = (s: CubieState, i: number) => s[EP + i] === i && s[EO + i] === 0;

const CROSS_EDGES = [4, 5, 6, 7];
/** F2L slots with the cross on D: [corner, edge]. */
const SLOTS: readonly { name: string; corner: number; edge: number }[] = [
  { name: 'FR', corner: 4, edge: 8 },
  { name: 'FL', corner: 5, edge: 9 },
  { name: 'BL', corner: 6, edge: 10 },
  { name: 'BR', corner: 7, edge: 11 },
];

const crossDone = (s: CubieState) => CROSS_EDGES.every((e) => edgeOk(s, e));
const solvedSlots = (s: CubieState) => SLOTS.filter((sl) => cornerOk(s, sl.corner) && edgeOk(s, sl.edge));
const f2lDone = (s: CubieState) => crossDone(s) && solvedSlots(s).length === 4;
const eoDone = (s: CubieState) => [0, 1, 2, 3].every((i) => s[EO + i] === 0);
const ollDone = (s: CubieState) => eoDone(s) && [0, 1, 2, 3].every((i) => s[CO + i] === 0);

/** U-turn offset (0..3) shared by all four LL corners, or -1. */
function llOffset(s: CubieState, base: number): number {
  const d = (s[base]! - 0 + 4) % 4;
  for (let i = 1; i < 4; i++) if ((s[base + i]! - i + 4) % 4 !== d) return -1;
  return d;
}
const cornersPermuted = (s: CubieState) => llOffset(s, CP) >= 0;
const pllDone = (s: CubieState) => {
  const d = llOffset(s, CP);
  return d >= 0 && d === llOffset(s, EP);
};
const AUF_NAMES = ['', 'U', 'U2', "U'"];

// Roux blocks with the first block on L and both blocks on D.
const FB = { corners: [5, 6], edges: [6, 9, 10] };
const SB = { corners: [4, 7], edges: [4, 8, 11] };
const blockDone = (s: CubieState, b: typeof FB) => b.corners.every((c) => cornerOk(s, c)) && b.edges.every((e) => edgeOk(s, e));
const U_MOVES = [1, 2, -1].map((amount) => moveState({ family: 'U', amount: amount as 1 | 2 | -1 }));
const llCornersDone = (s: CubieState) =>
  [s, ...U_MOVES.map((u) => multiply(s, u))].some((t) => [0, 1, 2, 3].every((i) => cornerOk(t, i)));

// ZZ
const eoAll = (s: CubieState) => {
  for (let i = 0; i < 12; i++) if (s[EO + i] !== 0) return false;
  return true;
};
const eoLineDone = (s: CubieState) => eoAll(s) && edgeOk(s, 5) && edgeOk(s, 7);
const zzF2lDone = (s: CubieState) =>
  [4, 5, 6, 7].every((c) => cornerOk(s, c)) && [4, 5, 6, 7, 8, 9, 10, 11].every((e) => edgeOk(s, e));

// ------------------------------------------------------------ helpers

function firstIndex(from: number, n: number, pred: (i: number) => boolean): number {
  for (let i = from; i < n; i++) if (pred(i)) return i;
  return -1;
}

/** Whether `after` is `before` with only the U layer turned. */
const isUAdjust = (before: CubieState, after: CubieState) => U_MOVES.some((u) => statesEqual(multiply(before, u), after));

const PERPENDICULAR: Record<Face, Face[]> = {
  U: ['F', 'R', 'B', 'L'], D: ['F', 'R', 'B', 'L'],
  F: ['U', 'R', 'D', 'L'], B: ['U', 'R', 'D', 'L'],
  R: ['U', 'F', 'D', 'B'], L: ['U', 'F', 'D', 'B'],
};

/** The state turned (first fitting rotation) so colour `c` is down, not yet recoloured. */
function turnDown(s: CubieState, c: Face): CubieState {
  const want = FACES.indexOf(c);
  for (const r of ROTATIONS) {
    const t = multiply(s, r.state);
    if (t[CT + 3] === want) return t;
  }
  throw new Error('turnDown: invalid centres');
}

// ------------------------------------------------------------ methods

interface Analysis {
  milestones: Milestone[];
  /** The view used for pre-AUF detection, one per state. */
  views: CubieState[];
}

function analyseCfop(states: CubieState[]): Analysis {
  const n = states.length;
  // Cross: the colour whose cross completes first; ties go to the one whose F2L completes first, then D.
  const candidates = (['D', ...FACES.filter((f) => f !== 'D')] as Face[]).map((c) => {
    const turned = states.map((s) => turnDown(s, c));
    const views = turned.map(recolour);
    const cross = firstIndex(0, n, (i) => crossDone(views[i]!));
    const f2l = cross < 0 ? -1 : firstIndex(cross, n, (i) => f2lDone(views[i]!));
    return { c, turned, views, cross, f2l };
  });
  const rank = (x: number) => (x < 0 ? Infinity : x);
  const best = candidates.reduce((a, b) =>
    rank(b.cross) < rank(a.cross) || (rank(b.cross) === rank(a.cross) && rank(b.f2l) < rank(a.f2l)) ? b : a,
  );
  const { views } = best;
  const ms: Milestone[] = [];
  if (best.cross < 0) return { milestones: ms, views };
  ms.push({ step: 'cross', at: best.cross, caseName: best.c });

  // F2L pairs. Slots are credited by the pieces in them (rotations move slots), named by position.
  let at = best.cross;
  const credited = new Set<number>();
  const cornerId = (t: number, pos: number) => best.turned[t]![CP + pos]!;
  for (let k = 1; k <= 4; k++) {
    const t = firstIndex(at, n, (i) => crossDone(views[i]!) && solvedSlots(views[i]!).length >= k);
    if (t < 0) return { milestones: ms, views };
    const slot = solvedSlots(views[t]!).find((sl) => !credited.has(cornerId(t, sl.corner)))!;
    credited.add(cornerId(t, slot.corner));
    ms.push({ step: `f2l-${k}`, at: t, caseName: slot.name });
    at = t;
  }

  // OLL, possibly in two looks.
  const tF2l = at;
  const tOll = firstIndex(tF2l, n, (i) => f2lDone(views[i]!) && ollDone(views[i]!));
  const tEo = firstIndex(tF2l, n, (i) => f2lDone(views[i]!) && eoDone(views[i]!));
  if (tOll < 0) {
    if (tEo > tF2l) ms.push({ step: 'eoll', at: tEo, caseName: classifyEdgeOrientation(views[tF2l]!), ll: true });
    return { milestones: ms, views };
  }
  if (tEo > tF2l && tEo < tOll) {
    ms.push({ step: 'eoll', at: tEo, caseName: classifyEdgeOrientation(views[tF2l]!), ll: true });
    ms.push({ step: 'ocll', at: tOll, caseName: ollName(views[tEo]!), ll: true });
  } else {
    ms.push({ step: 'oll', at: tOll, caseName: ollName(views[tF2l]!), ll: true });
  }

  // PLL, possibly in two looks.
  const llIntact = (i: number) => f2lDone(views[i]!) && ollDone(views[i]!);
  const tPll = firstIndex(tOll, n, (i) => llIntact(i) && pllDone(views[i]!));
  const tCp = firstIndex(tOll, n, (i) => llIntact(i) && cornersPermuted(views[i]!));
  if (tPll < 0) {
    if (tCp > tOll) ms.push({ step: 'cpll', at: tCp, caseName: classifyCornerPerm(views[tOll]!), ll: true });
    return { milestones: ms, views };
  }
  if (tCp > tOll && tCp < tPll) {
    ms.push({ step: 'cpll', at: tCp, caseName: classifyCornerPerm(views[tOll]!), ll: true });
    ms.push({ step: 'epll', at: tPll, caseName: pllName(views[tCp]!), ll: true });
  } else {
    ms.push({ step: 'pll', at: tPll, caseName: pllName(views[tOll]!), ll: true });
  }

  const tSolved = firstIndex(tPll, n, (i) => isSolvedCubie(states[i]!));
  if (tSolved > tPll) ms.push({ step: 'auf', at: tSolved, caseName: AUF_NAMES[llOffset(views[tPll]!, CP)] });
  return { milestones: ms, views };
}

function ollName(s: CubieState): string {
  const c = classifyOll(s);
  return c === 0 ? 'OLL skip' : c === null ? 'OLL ?' : `OLL ${c}`;
}

function pllName(s: CubieState): string {
  const c = classifyPll(s);
  return c === 'solved' ? 'PLL skip' : c === null ? 'PLL ?' : `${c}-perm`;
}

/** Slice whose axis passes through the centre at `pos` (moves the ring around that centre). */
const SLICE_FOR: Record<Face, 'M' | 'E' | 'S'> = { L: 'M', R: 'M', U: 'E', D: 'E', F: 'S', B: 'S' };

/**
 * Views of a state with colour `left` on L and `down` on D, for each of the
 * four turns of the slice between L and R (Roux blocks ignore that slice).
 */
function rouxViews(s: CubieState, left: Face, down: Face): CubieState[] {
  const pos = FACES.find((_, f) => FACES[s[CT + f]!] === left)!;
  const q = moveState({ family: SLICE_FOR[pos], amount: 1 });
  const out: CubieState[] = [];
  let t = s;
  for (let k = 0; k < 4; k++) {
    const v = reframe(t, { L: left, D: down });
    if (v) out.push(v);
    t = multiply(t, q);
  }
  return out;
}

function analyseRoux(states: CubieState[]): Analysis {
  const n = states.length;
  const frames = FACES.flatMap((left) => PERPENDICULAR[left].map((down) => ({ left, down })));
  const scored = frames.map((fr) => {
    const views = states.map((s) => rouxViews(s, fr.left, fr.down));
    const fb = firstIndex(0, n, (i) => views[i]!.some((v) => blockDone(v, FB)));
    const sb = fb < 0 ? -1 : firstIndex(fb, n, (i) => views[i]!.some((v) => blockDone(v, FB) && blockDone(v, SB)));
    return { fr, views, fb, sb };
  });
  const rank = (x: number) => (x < 0 ? Infinity : x);
  const best = scored.reduce((a, b) =>
    rank(b.fb) < rank(a.fb) || (rank(b.fb) === rank(a.fb) && rank(b.sb) < rank(a.sb)) ? b : a,
  );
  const views = best.views.map((vs) => vs[0]!);
  const ms: Milestone[] = [];
  if (best.fb < 0) return { milestones: ms, views };
  ms.push({ step: 'first-block', at: best.fb });
  if (best.sb < 0) return { milestones: ms, views };
  ms.push({ step: 'second-block', at: best.sb });
  const tCmll = firstIndex(best.sb, n, (i) =>
    best.views[i]!.some((v) => blockDone(v, FB) && blockDone(v, SB) && llCornersDone(v)),
  );
  if (tCmll < 0) return { milestones: ms, views };
  ms.push({ step: 'cmll', at: tCmll, ll: true });
  const tSolved = firstIndex(tCmll, n, (i) => isSolvedCubie(states[i]!));
  if (tSolved >= 0) ms.push({ step: 'lse', at: tSolved });
  return { milestones: ms, views };
}

function analyseZz(states: CubieState[]): Analysis {
  const n = states.length;
  const frames = FACES.flatMap((down) => PERPENDICULAR[down].map((front) => ({ down, front })));
  const scored = frames.map((fr) => {
    const views = states.map((s) => reframe(s, { D: fr.down, F: fr.front })!);
    const eo = firstIndex(0, n, (i) => eoLineDone(views[i]!));
    const f2l = eo < 0 ? -1 : firstIndex(eo, n, (i) => zzF2lDone(views[i]!));
    return { views, eo, f2l };
  });
  const rank = (x: number) => (x < 0 ? Infinity : x);
  const best = scored.reduce((a, b) =>
    rank(b.eo) < rank(a.eo) || (rank(b.eo) === rank(a.eo) && rank(b.f2l) < rank(a.f2l)) ? b : a,
  );
  const ms: Milestone[] = [];
  if (best.eo < 0) return { milestones: ms, views: best.views };
  ms.push({ step: 'eoline', at: best.eo });
  if (best.f2l < 0) return { milestones: ms, views: best.views };
  ms.push({ step: 'f2l', at: best.f2l });
  const tSolved = firstIndex(best.f2l, n, (i) => isSolvedCubie(states[i]!));
  if (tSolved >= 0) ms.push({ step: 'll', at: tSolved, ll: true });
  return { milestones: ms, views: best.views };
}

// ------------------------------------------------------------ timing

function toSplits(method: Method, record: SolveRecord, a: Analysis): StepSplit[] {
  const moves: readonly TimedMove[] = record.moves;
  const origin = record.events.timerStartMs ?? record.events.firstTurnMs ?? moves[0]?.startMs ?? 0;
  let prevAt = 0;
  let prevEnd = origin;
  return a.milestones.map((m) => {
    const startMs = prevEnd;
    const endMs = m.at > prevAt ? moves[m.at - 1]!.endMs : startMs;
    let progress = -1;
    let moveCount = 0;
    for (let i = prevAt; i < m.at; i++) {
      const mv = moves[i]!.move;
      if (isRotation(mv)) continue;
      moveCount++;
      if (progress < 0 && !(m.ll && isUAdjust(a.views[i]!, a.views[i + 1]!))) progress = i;
    }
    const recognitionMs = progress < 0 ? endMs - startMs : Math.max(0, moves[progress]!.startMs - startMs);
    prevAt = m.at;
    prevEnd = endMs;
    const split: StepSplit = {
      method,
      step: m.step,
      startMs,
      endMs,
      recognitionMs,
      executionMs: endMs - startMs - recognitionMs,
      moveCount,
    };
    if (m.caseName !== undefined) split.caseName = m.caseName;
    return split;
  });
}

/** The cube state before the first move and after every move. */
export function statesOf(record: SolveRecord): CubieState[] {
  const states = [fromFacelets(record.startState)];
  for (const tm of record.moves) states.push(applyMoveCubie(states[states.length - 1]!, tm.move));
  return states;
}

/** Split a solve into method steps using the cube state after every move. */
export function segment(record: SolveRecord, method: Method): StepSplit[] {
  const states = statesOf(record);
  const analysis = method === 'CFOP' ? analyseCfop(states) : method === 'Roux' ? analyseRoux(states) : analyseZz(states);
  return toSplits(method, record, analysis);
}
