/**
 * Last layer, fitted as whole algorithms. A fast last layer is often half hidden by the hands, so decoding it
 * turn by turn drifts. But once F2L is solved, the rest of a CFOP solve can only be
 *   AUF, an OLL algorithm (or a skip), AUF, a PLL algorithm (or a skip), AUF
 * and it ends solved. So: list every such route from the decoded F2L-solved state (the solver's own
 * algorithms first, then the reference ones), fit each route's turns to the frames in time (dynamic
 * programming over which frame each turn happens by, scoring the colours seen against the state the route
 * predicts), and keep the best. The OLL and PLL cases are certain from the state; the exact algorithm and the
 * times come from the frames.
 */
import { FACES, SOLVED_FACELETS, type Face, type FrameObservation, type Move, type MoveFamily } from '@cube/contracts';
import { applyMoves, isRotation, OLL_ALGS, parseAlg, PLL_ALGS, ROTATIONS, invertAlg } from '@cube/engine';
import { algSteps } from './algTrack.js';
import { CAM, type DecodeOutput } from './decode.js';

const SIDE_INDEX: Record<string, number> = { up: 0, right: 1, front: 2, down: 3, left: 4, back: 5 };
const U = (k: number): Move[] => (k === 0 ? [] : [{ family: 'U', amount: k === 1 ? 1 : k === 2 ? 2 : -1 }]);

function f2lSolved(f: string): boolean {
  for (let i = 27; i < 36; i++) if (f[i] !== f[31]) return false;
  for (const base of [9, 18, 36, 45]) for (let i = 3; i < 9; i++) if (f[base + i] !== f[base + 4]) return false;
  return true;
}
const oriented = (f: string) => { for (let i = 0; i < 9; i++) if (f[i] !== f[4]) return false; return true; };
const solved = (f: string) => { for (let i = 0; i < 54; i++) if (f[i] !== f[i - (i % 9) + 4]) return false; return true; };
const solvedUpToAuf = (f: string) => [0, 1, 2, 3].some((k) => solved(applyMoves(f, U(k))));

export interface LastLayerRoute {
  /** As the solver writes it, last layer on top. */
  shown: Move[];
  oll: string;
  pll: string;
  /** Fixed-frame face-turn steps (one or two turns each), one per move of `shown`. */
  steps: Move[][];
  /** Steps done when the OLL (with its AUF) and the PLL (with its AUF) are complete. */
  ollEnd: number;
  pllEnd: number;
  /** Every step count the solver may pause at: before and after each AUF (recognising a case). */
  rests: number[];
  /** How many of its two algorithms are a mirror or inverse of a reference algorithm, not the reference itself. */
  variants: number;
  /** Index into ROTATIONS of the hold `shown` is written for (last layer on top). */
  view: number;
}

const SWAP: Partial<Record<MoveFamily, MoveFamily>> = { R: 'L', L: 'R', r: 'l', l: 'r' };
/** Left-right mirror of an algorithm (the same shape for the mirrored case; M and x keep their direction). */
export function mirrorAlg(alg: readonly Move[]): Move[] {
  return alg.map((m) => ({ family: SWAP[m.family] ?? m.family, amount: m.family === 'M' || m.family === 'x' ? m.amount : (m.amount === 2 ? 2 : -m.amount) as Move['amount'] }));
}
/**
 * Each reference algorithm plus its mirror, inverse and mirrored inverse. Solvers use different algorithms for
 * the same case, and they leave the last layer permuted differently, so one algorithm per case misplaces the
 * PLL; these variants cover the common alternatives (each is kept only for the case it actually solves).
 */
function variants(alg: Move[]): Move[][] {
  const inv = invertAlg(alg);
  return [alg, mirrorAlg(alg), inv, mirrorAlg(inv)];
}
/**
 * Reference algorithms with their variants, each named for the case it actually solves (a mirror of an OLL 9
 * algorithm solves OLL 10, a mirror of Ga solves a different G perm).
 */
function named(table: { name: string; alg: Move[] }[], done: (f: string) => boolean): { name: string; alg: Move[]; variant: boolean }[] {
  const out: { name: string; alg: Move[]; variant: boolean }[] = [];
  for (const t of table) for (const [vi, alg] of variants(t.alg).entries()) {
    const caseState = applyMoves(SOLVED_FACELETS, invertAlg(alg));
    const match = table.find((r) => [0, 1, 2, 3].some((a) => done(applyMoves(caseState, [...U(a), ...r.alg]))));
    out.push({ name: match?.name ?? t.name, alg, variant: vi > 0 });
  }
  return out;
}
let tables: { oll: { name: string; alg: Move[]; variant: boolean }[]; pll: { name: string; alg: Move[]; variant: boolean }[] } | null = null;
function referenceTables() {
  tables ??= {
    oll: named(OLL_ALGS.map((a, i) => ({ name: `OLL ${i + 1}`, alg: parseAlg(a) })), (f) => f2lSolved(f) && oriented(f)),
    pll: named(Object.entries(PLL_ALGS).map(([n, a]) => ({ name: `${n}-perm`, alg: parseAlg(a) })), solvedUpToAuf),
  };
  return tables;
}

/** Every AUF/OLL/AUF/PLL/AUF route from an F2L-solved fixed-frame state to solved (empty if F2L is not solved). */
export function lastLayerRoutes(facelets: string, own: readonly Move[][] = [], preferView = -1): LastLayerRoute[] {
  const prefer = preferView >= 0 && f2lSolved(applyMoves(facelets, ROTATIONS[preferView]!.moves));
  const viewIndex = prefer ? preferView : ROTATIONS.findIndex((r) => f2lSolved(applyMoves(facelets, r.moves)));
  if (viewIndex < 0) return [];
  const view = ROTATIONS[viewIndex]!;
  const v = applyMoves(facelets, view.moves);
  const { oll, pll } = referenceTables();
  const olls = [...own.map((alg) => ({ name: 'own OLL', alg, variant: false })), ...oll];
  const plls = [{ name: 'PLL skip', alg: [] as Move[], variant: false }, ...own.map((alg) => ({ name: 'own PLL', alg, variant: false })), ...pll];
  const ollRoutes: { shown: Move[]; name: string; auf: number; variants: number }[] = [];
  if (oriented(v)) ollRoutes.push({ shown: [], name: 'OLL skip', auf: 0, variants: 0 });
  else for (const { name, alg, variant } of olls) for (let a = 0; a < 4; a++) {
    const shown = [...U(a), ...alg];
    const after = applyMoves(v, shown);
    if (f2lSolved(after) && oriented(after)) ollRoutes.push({ shown, name, auf: a ? 1 : 0, variants: variant ? 1 : 0 });
  }
  const out: LastLayerRoute[] = [];
  const seen = new Set<string>();
  for (const o of ollRoutes) {
    const afterOll = applyMoves(v, o.shown);
    for (const { name, alg, variant } of plls) for (let b = 0; b < 4; b++) {
      if (!alg.length && b) continue;
      const mid = [...o.shown, ...U(b), ...alg];
      const after = applyMoves(afterOll, [...U(b), ...alg]);
      if (!f2lSolved(after) || !solvedUpToAuf(after)) continue;
      const k = [0, 1, 2, 3].find((c) => solved(applyMoves(after, U(c))))!;
      const shown = [...mid, ...U(k)];
      const key = shown.map((m) => m.family + m.amount).join(' ');
      if (seen.has(key)) continue;
      seen.add(key);
      const fixed = [...view.moves, ...shown, ...invertAlg(view.moves)];
      const ollEnd = o.shown.length, pllEnd = mid.length;
      const rests = [...new Set([0, o.auf, ollEnd, ollEnd + (b ? 1 : 0), pllEnd, shown.length])];
      out.push({ shown, oll: o.name, pll: name, steps: algSteps(fixed), ollEnd, pllEnd, rests, view: viewIndex, variants: o.variants + (variant ? 1 : 0) });
    }
  }
  return out;
}

const FACE_INDEX = Object.fromEntries(FACES.map((f, i) => [f, i])) as Record<Face, number>;
const LETTER: Record<string, Face> = { W: 'U', R: 'R', G: 'F', Y: 'D', O: 'L', B: 'B' };
const STEP_COST = 0.3;
const MID_TURN_WEIGHT = 0.3;
/** A turn placed where the video shows no layer turning (within a few frames) costs this much more. */
const STILL_TURN_COST = 1.5;
/** ... and where it does show turning, up to this much less. */
const MOTION_BONUS = 0.5;
/**
 * Mid-algorithm states count this much: the solver's own algorithm for the case may differ from the one in
 * the route, so only the states after the OLL, after the PLL and at the end are certain.
 */
const MID_ALG_WEIGHT = 0.25;
/**
 * Cost of each frame spent part way through an algorithm. Solvers pause to recognise a case between
 * algorithms, not in the middle of one, so an algorithm is done in one go.
 */
const MID_ALG_DWELL = 0.4;
/**
 * Cost of each frame resting between algorithms (or before the first, after the last) while the video shows
 * a layer turning: the solver is not pausing to recognise a case then.
 */
const REST_IN_MOTION_COST = 2;
/** Extra cost of a turn on the frame straight after the previous turn (see the fit below). */
const BURST_COST = 3;

/**
 * Replaces the decoded path from the first F2L-solved state on with the best-fitting last-layer route.
 * Returns null when F2L is never solved on the path or no route exists.
 */
/** Index of the first decoded state with F2L solved (or the cube solved), or -1. */
export function f2lDoneIndex(out: DecodeOutput): number {
  return out.states.findIndex((s) => solved(s) || ROTATIONS.some((r) => f2lSolved(applyMoves(s, r.moves))));
}

/** `preferView`: the solver's grip when F2L ends (index into ROTATIONS), used if it has the last layer on top. */
export function fitLastLayer(out: DecodeOutput, observations: FrameObservation[], own: readonly Move[][] = [], stopMs = Infinity, preferView = -1, compareHolds = false): DecodeOutput | null {
  const k = f2lDoneIndex(out);
  if (k < 0) return null;
  const start = out.states[k]!;
  if (solved(start)) return { ...out, moves: out.moves.slice(0, k), states: out.states.slice(0, k + 1), solved: true };
  const routes = lastLayerRoutes(start, own, preferView);
  if (compareHolds) {
    const primary = routes[0]?.view ?? preferView;
    for (const [view, rotation] of ROTATIONS.entries()) {
      if (view !== primary && f2lSolved(applyMoves(start, rotation.moves))) routes.push(...lastLayerRoutes(start, own, view));
    }
  }
  if (!routes.length) return null;
  const t0 = k > 0 ? out.moves[k - 1]!.tMs : -Infinity;
  const rot0 = k > 0 ? out.moves[k - 1]!.rot : out.moves[0]?.rot ?? 0;
  // Frames after F2L, each as (fixed facelet, colour letter index, weight) under its best hold for `start`.
  // Each item scores every colour the state could put there: with colour probabilities (the decode's learned
  // confusions, e.g. orange read as red), log-odds; without, +w for the colour read and -w otherwise.
  const frames: { t: number; motion: number; items: [number, Float64Array][] }[] = [];
  for (const o of observations) {
    if (o.tMs <= t0 || o.tMs > stopMs + 300 || !o.cubeFound) continue;
    const raw: [number, number, number][] = [];
    const per: Float64Array[] = [];
    for (const s of o.sides) s.stickers.forEach((r, i) => {
      if (!r.color || r.confidence <= 0.5) return;
      raw.push([SIDE_INDEX[s.side]! * 9 + i, FACE_INDEX[LETTER[r.color]!], r.confidence]);
      const sc = new Float64Array(6);
      const probs = (r as { probs?: Partial<Record<string, number>> }).probs;
      for (const [letter, face] of Object.entries(LETTER)) {
        const fi = FACE_INDEX[face];
        sc[fi] = probs ? Math.max(-3, Math.min(1.5, Math.log(6 * (probs[letter] ?? 0) + 1e-9))) : letter === r.color ? r.confidence : -r.confidence;
      }
      per.push(sc);
    });
    if (raw.length < 4) continue;
    let best = rot0, bs = -Infinity;
    for (let c = 0; c < 24; c++) {
      let sc = 0;
      for (const [j, l, w] of raw) sc += start[CAM[c]![j]!] === FACES[l] ? w : -w;
      if (sc > bs + (c === rot0 ? -0.5 : 0)) { bs = sc; best = c; }
    }
    const wt = o.midTurn ? MID_TURN_WEIGHT : 1;
    const motion = Math.max(0, ...(o.motion ?? []).map((c) => c.confidence));
    frames.push({ t: o.tMs, motion, items: raw.map(([j], q) => [CAM[best]![j]!, per[q]!.map((x) => x * wt)]) });
  }
  // Cost of a turn being entered at frame i, from the turning seen around it.
  const enterCost = frames.map((_, i) => {
    let m = 0;
    for (let d = -3; d <= 3; d++) m = Math.max(m, frames[i + d]?.motion ?? 0);
    return STEP_COST + (m > 0 ? -MOTION_BONUS * m : STILL_TURN_COST);
  });
  // Turning seen at (or right next to) each frame, for resting between algorithms.
  const restMotion = frames.map((_, i) => Math.max(frames[i - 1]?.motion ?? 0, frames[i]!.motion, frames[i + 1]?.motion ?? 0));
  const score = (f: string, i: number) => { let s = 0; for (const [p, sc] of frames[i]!.items) s += sc[FACE_INDEX[f[p] as Face]]!; return s; };
  let bestRoute: { route: LastLayerRoute; score: number; times: number[]; states: string[] } | null = null;
  for (const route of routes) {
    const states = [start];
    for (const st of route.steps) states.push(applyMoves(states.at(-1)!, st));
    const n = states.length, F = frames.length;
    const sure = new Set(route.rests);
    const weight = states.map((_, j) => (sure.has(j) ? 1 : MID_ALG_WEIGHT));
    if (!F) break;
    // fresh[j]: best score with step j entered at the current frame; held[j]: entered at an earlier frame.
    // A step entered on the frame right after the previous one (30 turns a second at 30 fps) costs BURST_COST
    // more: algorithms do peak that fast, but only for a turn or two.
    let fresh = new Float64Array(n).fill(-Infinity);
    let held = new Float64Array(n).fill(-Infinity);
    held[0] = 0;
    // heldFromFresh[j][i]: held at step j at frame i came from entering it at frame i-1.
    const heldFromFresh: Uint8Array[] = Array.from({ length: n }, () => new Uint8Array(F));
    // freshFromFresh[j][i]: step j entered at frame i straight after step j-1 was entered at frame i-1.
    const freshFromFresh: Uint8Array[] = Array.from({ length: n }, () => new Uint8Array(F));
    for (let i = 0; i < F; i++) {
      const nf = new Float64Array(n).fill(-Infinity);
      const nh = new Float64Array(n).fill(-Infinity);
      for (let j = 0; j < n; j++) {
        const sc = weight[j]! * score(states[j]!, i);
        if (j > 0) {
          const burst = fresh[j - 1]! - BURST_COST > held[j - 1]!;
          nf[j] = (burst ? fresh[j - 1]! - BURST_COST : held[j - 1]!) - enterCost[i]! + sc;
          freshFromFresh[j]![i] = burst ? 1 : 0;
        }
        const dwell = sure.has(j) ? REST_IN_MOTION_COST * restMotion[i]! : MID_ALG_DWELL;
        const fromFresh = fresh[j]! > held[j]!;
        nh[j] = (fromFresh ? fresh[j]! : held[j]!) - dwell + sc;
        heldFromFresh[j]![i] = fromFresh ? 1 : 0;
      }
      fresh = nf;
      held = nh;
    }
    const endFresh = fresh[n - 1]! > held[n - 1]!;
    const dp = endFresh ? fresh : held;
    const total = dp[n - 1]!;
    if (!Number.isFinite(total)) continue;
    if (!bestRoute || total > bestRoute.score) {
      // Backtrack the frame each step was entered.
      const times = new Array<number>(n).fill(0);
      let j = n - 1, isFresh = endFresh;
      for (let i = F - 1; i >= 0 && j > 0; i--) {
        if (isFresh) { times[j] = frames[i]!.t; isFresh = freshFromFresh[j]![i] === 1; j--; }
        else isFresh = heldFromFresh[j]![i] === 1;
      }
      bestRoute = { route, score: total, times, states };
    }
  }
  if (!bestRoute) return null;
  const moves = out.moves.slice(0, k);
  const states = out.states.slice(0, k + 1);
  const shownFaces = bestRoute.route.shown.filter((m) => !isRotation(m));
  // Each step is written as the route's move (last layer on top, wide turns as wide turns); a step of two
  // face turns shows its move once, on the last turn.
  bestRoute.route.steps.forEach((st, j) => {
    st.forEach((m, q) => {
      moves.push({ move: m, tMs: bestRoute!.times[j + 1]!, rot: rot0, shown: q === st.length - 1 ? shownFaces[j]! : null });
      states.push(applyMoves(states.at(-1)!, [m]));
    });
  });
  let step = 0;
  const shownTimes = bestRoute.route.shown.map((m, i) => {
    if (!isRotation(m)) return bestRoute!.times[++step]!;
    const hasNextTurn = bestRoute!.route.shown.slice(i + 1).some((next) => !isRotation(next));
    return bestRoute!.times[hasNextTurn ? step + 1 : step] ?? 0;
  });
  return { ...out, moves, states, solved: true, lastLayer: {
    from: k, view: bestRoute.route.view, oll: bestRoute.route.oll, pll: bestRoute.route.pll,
    shown: bestRoute.route.shown, shownTimes,
  }, log: [...out.log, `last layer fitted: ${bestRoute.route.oll}, ${bestRoute.route.pll} (${routes.length} routes)`] };
}
