/**
 * Forced alignment of vision output to a known solve: given the scramble and
 * the move sequence (from a video description, or a PLL algorithm with
 * scramble = its inverse), find for every frame which point of the solution
 * and which camera-relative cube orientation best explain the readings, with
 * time only moving forward (Viterbi). Gives per-move timestamps and an
 * estimate of sticker accuracy on real video without hand labelling.
 */
import { FACES, WCA_SCHEME, type ColorScheme, type ColorLabel, type Face, type FrameObservation, type Move, type ViewSide } from '@cube/contracts';
import { applyMoves, parseAlg, ROTATIONS } from '@cube/engine';
import { SOLVED_FACELETS } from '@cube/contracts';

const SIDE_FACE: Record<ViewSide, Face> = { up: 'U', right: 'R', front: 'F', down: 'D', left: 'L', back: 'B' };

export interface AlignOptions {
  scheme?: ColorScheme;
  /** Score cost of the cube changing orientation relative to the camera between frames. */
  reorientCost?: number;
  /** Max solution moves advanced between two consecutive observed frames. */
  maxStep?: number;
}

export interface Alignment {
  /** Per observation: solution moves completed and the camera rotation index. */
  path: { frame: number; tMs: number; t: number; rot: number }[];
  /** Time (ms) at which each solution move is first seen completed; null if never. */
  moveDoneMs: (number | null)[];
  /** Stickers reported with a colour on frames not flagged mid-turn, and how many agree with the aligned state. */
  reported: number;
  agree: number;
  /** Same, for readings with confidence > 0.9. */
  confident: number;
  confidentAgree: number;
  /** Whether the path reaches the end of the solution. */
  reachedEnd: boolean;
}

/** Expected 9 colours of every camera side for state index t under rotation c. */
export function expectedGrids(stateFacelets: string[], scheme: ColorScheme): Record<ViewSide, ColorLabel[]>[][] {
  return stateFacelets.map((f) =>
    ROTATIONS.map((r) => {
      const seen = applyMoves(f, r.moves);
      const grids = {} as Record<ViewSide, ColorLabel[]>;
      for (const side of Object.keys(SIDE_FACE) as ViewSide[]) {
        const fi = FACES.indexOf(SIDE_FACE[side]);
        grids[side] = Array.from(seen.slice(fi * 9, fi * 9 + 9), (ch) => scheme[ch as Face]);
      }
      return grids;
    }),
  );
}

function frameScore(obs: FrameObservation, grids: Record<ViewSide, ColorLabel[]>): number {
  let s = 0;
  for (const side of obs.sides) {
    const g = grids[side.side];
    side.stickers.forEach((r, i) => {
      if (!r.color) return;
      const w = 0.3 + 0.7 * r.confidence;
      s += r.color === g[i] ? w : -w;
    });
  }
  return obs.midTurn ? s * 0.3 : s;
}

export function alignToSolution(observations: FrameObservation[], scramble: string | Move[], solution: string | Move[], opts: AlignOptions = {}): Alignment {
  const scheme = opts.scheme ?? WCA_SCHEME;
  const P = opts.reorientCost ?? 4;
  const maxStep = opts.maxStep ?? 2;
  const sol = typeof solution === 'string' ? parseAlg(solution) : solution;
  const scr = typeof scramble === 'string' ? parseAlg(scramble) : scramble;
  const states = [applyMoves(SOLVED_FACELETS, scr)];
  for (const m of sol) states.push(applyMoves(states[states.length - 1]!, [m]));
  const grids = expectedGrids(states, scheme);
  const T = states.length;
  const C = ROTATIONS.length;
  const NEG = -1e18;
  let prev = new Float64Array(T * C).fill(NEG);
  // Start: anywhere at t = 0, any orientation.
  for (let c = 0; c < C; c++) prev[c] = 0;
  const back: Int32Array[] = [];
  for (const obs of observations) {
    const cur = new Float64Array(T * C).fill(NEG);
    const bp = new Int32Array(T * C).fill(-1);
    // Best previous per t over all orientations (for re-orienting).
    const bestAt = new Float64Array(T).fill(NEG);
    const bestC = new Int32Array(T);
    for (let t = 0; t < T; t++) {
      for (let c = 0; c < C; c++) {
        const v = prev[t * C + c]!;
        if (v > bestAt[t]!) {
          bestAt[t] = v;
          bestC[t] = c;
        }
      }
    }
    for (let t = 0; t < T; t++) {
      for (let c = 0; c < C; c++) {
        let best = NEG;
        let arg = -1;
        for (let d = 0; d <= maxStep && d <= t; d++) {
          const tp = t - d;
          const stay = prev[tp * C + c]!;
          if (stay > best) [best, arg] = [stay, tp * C + c];
          const re = bestAt[tp]! - P;
          if (re > best) [best, arg] = [re, tp * C + bestC[tp]!];
        }
        if (arg < 0) continue;
        cur[t * C + c] = best + frameScore(obs, grids[t]![c]!);
        bp[t * C + c] = arg;
      }
    }
    back.push(bp);
    prev = cur;
  }
  // Prefer finishing at the end of the solution when that scores within reach.
  let end = 0;
  for (let i = 1; i < T * C; i++) if (prev[i]! > prev[end]!) end = i;
  const endBest = prev[end]!;
  let endSolved = (T - 1) * C;
  for (let c = 0; c < C; c++) if (prev[(T - 1) * C + c]! > prev[endSolved]!) endSolved = (T - 1) * C + c;
  if (prev[endSolved]! > endBest - 2 * P) end = endSolved;

  const idx: number[] = new Array(observations.length);
  let k = end;
  for (let f = observations.length - 1; f >= 0; f--) {
    idx[f] = k;
    k = back[f]![k]!;
  }
  const path = observations.map((o, f) => ({ frame: o.frame, tMs: o.tMs, t: Math.floor(idx[f]! / C), rot: idx[f]! % C }));
  const moveDoneMs: (number | null)[] = new Array(sol.length).fill(null);
  for (const p of path) for (let m = 0; m < p.t; m++) if (moveDoneMs[m] === null) moveDoneMs[m] = p.tMs;
  let reported = 0, agree = 0, confident = 0, confidentAgree = 0;
  observations.forEach((o, f) => {
    if (o.midTurn) return;
    const g = grids[path[f]!.t]![path[f]!.rot]!;
    for (const side of o.sides) {
      side.stickers.forEach((r, i) => {
        if (!r.color) return;
        const ok = r.color === g[side.side][i];
        reported++;
        if (ok) agree++;
        if (r.confidence > 0.9) {
          confident++;
          if (ok) confidentAgree++;
        }
      });
    }
  });
  return { path, moveDoneMs, reported, agree, confident, confidentAgree, reachedEnd: path[path.length - 1]!.t === T - 1 };
}
