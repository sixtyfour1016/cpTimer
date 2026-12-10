/**
 * Minimal beam-search decoder: known start (scramble) and known end (solved),
 * search the move sequence that best explains per-frame sticker readings.
 *
 * Hypothesis = cube state (fixed frame, face turns only) + camera orientation
 * (one of 24). Slices, wide moves and rotations are face turns plus an
 * orientation change, so face turns and re-orientation cover every move.
 * Each frame step: stay, or one face turn. Score = agreement of readings with
 * the hypothesis' predicted stickers, minus a cost per move and per re-orientation.
 */
import { FACES, SOLVED_FACELETS, WCA_SCHEME, type ColorScheme, type Face, type FrameObservation, type Move, type MoveAmount, type MoveFamily } from '@cube/contracts';
import { applyMove, applyMoves, faceletPermutation, fromFacelets, isSolved, parseAlg, ROTATIONS, toFacelets, type CubieState } from '@cube/engine';
import { lastLayerMacros, type Macro } from './lastLayer.js';
import { macroSteps } from './algTrack.js';

const SIDE_FACE: Record<string, Face> = { up: 'U', right: 'R', front: 'F', down: 'D', left: 'L', back: 'B' };
const FACE_MOVES: Move[] = (['U', 'D', 'R', 'L', 'F', 'B'] as MoveFamily[]).flatMap((family) =>
  ([1, -1, 2] as MoveAmount[]).map((amount) => ({ family, amount })),
);

/**
 * For each of the 24 orientations c: camera facelet j shows fixed-frame facelet CAM[c][j].
 * Composed from the rotation's facelet permutations (after a move, j shows what src[j] showed).
 */
export const CAM: Int32Array[] = ROTATIONS.map((r) => {
  let ids = Array.from({ length: 54 }, (_, i) => i);
  for (const m of r.moves) {
    const q = m.amount === 1 ? 1 : m.amount === 2 ? 2 : 3;
    const src = faceletPermutation(m.family, q);
    ids = src.map((i) => ids[i]!);
  }
  return Int32Array.from(ids);
});

export interface DecodeOptions {
  scheme?: ColorScheme;
  beam?: number;
  moveCost?: number;
  reorientCost?: number;
  /** Process every n-th observation (moves allowed per step stays 1). */
  stride?: number;
  /**
   * Score stickers by colour probabilities when readings carry them: each sticker adds
   * w * clamp(log(6 p(colour)), -3, 1.5) for the colour the hypothesis predicts, instead of +-w.
   */
  soft?: boolean;
  /**
   * Lowest score one side can contribute per frame (default: no floor). A wrongly detected face
   * then costs at most this much, instead of forcing a phantom turn.
   */
  faceFloor?: number;
  /** Allow whole OLL / PLL algorithms as single steps once F2L is solved (default true). */
  macros?: boolean;
  /** How many leading hypotheses may re-orient each frame (default: the whole beam). */
  reorientTop?: number;
  /**
   * Weight of turn-reader evidence (observations' `motion` cues, see vision/src/refiner/turnReader.ts).
   * When > 0 and a frame has cues, a face turn costs moveCost - motionWeight * log((q + motionFloor) / motionPrior),
   * where q is the strongest cue for that camera slab and direction within `motionWindow` observations.
   */
  motionWeight?: number;
  motionFloor?: number;
  motionPrior?: number;
  motionWindow?: number;
  /** Drop a frame's stickers on camera slabs whose turn evidence (either direction) exceeds this. */
  motionDrop?: number;
  /** The solver's own last-layer algorithms (OLL or PLL, last layer on U), preferred by the last-layer macros. */
  algs?: string[];
  /** Extra cost (in moveCost units) of an OLL end state no single known algorithm reaches (default 0.25). */
  indirectCost?: number;
  /**
   * Also return up to this many other solved paths (best first), for per-fact confidence (see
   * reconstruction.ts `confidence`). Default 0: off, decoding is unchanged either way. The beam merges
   * paths that reach the same state in the same frame, so these are the best alternatives that survived
   * to a solved state, not a full n-best list.
   */
  alternatives?: number;
  /**
   * A turn may not undo the previous turn of the same face within this many ms (default 0: off).
   * X then X' (or X2 X2) that fast is detector noise, never a real solve.
   */
  sameFaceGapMs?: number;
  /**
   * Physical speed limit (default 0: off): a turn on a different axis may not start within this many ms
   * of the path's previous turn. Same-axis turns are exempt (R L' together is how a slice shows up).
   */
  minTurnGapMs?: number;
  /** Optional camera orientation prior, derived from geometry and centres by the fast-video decoder. */
  poseOrientations?: boolean;
  /**
   * Cost per wasted quarter turn (default 0: off) in a run of same-axis turns within `runWindowMs`:
   * quarter turns made minus the quarter turns the run's net effect needs (L' L' L2 wastes 4, D' D' none).
   */
  wasteCost?: number;
  runWindowMs?: number;
  /**
   * Follow last-layer algorithms move by move instead of jumping to their end state (default false).
   * Once F2L is solved, each candidate algorithm becomes a committed script: every frame the path may
   * advance 0, 1 or 2 of its turns, each intermediate state is scored against the frame, and each turn
   * gets its own time. Entry costs the macro price; each turn inside costs `trackStepCost`.
   */
  llTrack?: boolean;
  trackStepCost?: number;
  /** How many leading hypotheses may start a tracked algorithm each frame (default 10). */
  trackTop?: number;
}

export interface DecodeOutput {
  /** Fixed-frame face turns; `rot` is the camera orientation (index into CAM) when the turn was made. */
  moves: { move: Move; tMs: number; rot: number; shown?: Move | null }[];
  /** Fixed-frame facelets after each decoded move (index 0 = start). */
  states: string[];
  solved: boolean;
  log: string[];
  /** Score of the returned path (higher is better). */
  score: number;
  /** The fitted last layer, including its solver-written moves and their frame-derived times. */
  lastLayer?: { from: number; view: number; oll: string; pll: string; shown: Move[]; shownTimes: number[] };
  /** With opts.alternatives: other solved paths, best first, each with its moves and score. */
  alternatives?: { moves: DecodeOutput['moves']; score: number }[];
}

interface Hyp {
  state: CubieState;
  facelets: string;
  rot: number;
  score: number;
  parent: Hyp | null;
  move: Move | null;
  tMs: number;
  /** Reached solved; later frames are not scored. */
  done?: boolean;
  /** A whole last-layer algorithm taken as this step (see lastLayer.ts). */
  macro?: Macro;
  /** Current run of same-axis turns: axis, start time, quarter turns made, net turn per face of the axis, waste so far. */
  run?: { axis: number; t0: number; qt: number; net: [number, number]; waste: number };
  /** Inside a tracked last-layer algorithm: its steps, how many are done, and whether the view may re-orient freely. */
  track?: { id: string; steps: Move[][]; pos: number; free: boolean; name: string };
  /** Face turns made by this step when more than one (a tracked slice turn); `move` is the last of them. */
  moves?: Move[];
}

/** The k best hypotheses by score, best first (selection, then a sort of only those k). */
export function topK<T extends { score: number }>(xs: T[], k: number): T[] {
  if (xs.length > k) {
    // Quickselect for the k-th largest score.
    const v = Float64Array.from(xs, (x) => x.score);
    let lo = 0, hi = v.length - 1;
    const target = k - 1;
    while (lo < hi) {
      const pivot = v[(lo + hi) >> 1]!;
      let i = lo, j = hi;
      while (i <= j) {
        while (v[i]! > pivot) i++;
        while (v[j]! < pivot) j--;
        if (i <= j) { const t = v[i]!; v[i] = v[j]!; v[j] = t; i++; j--; }
      }
      if (target <= j) hi = j; else if (target >= i) lo = i; else break;
    }
    const thr = v[target]!;
    const above = xs.filter((x) => x.score > thr);
    const at = xs.filter((x) => x.score === thr);
    xs = above.concat(at.slice(0, k - above.length));
  }
  return xs.sort((a, b) => b.score - a.score);
}

export function decodeObservations(observations: FrameObservation[], scramble: string, opts: DecodeOptions = {}): DecodeOutput {
  const scheme = opts.scheme ?? WCA_SCHEME;
  const beam = opts.beam ?? 600;
  const moveCost = opts.moveCost ?? 1.5;
  const reorientCost = opts.reorientCost ?? 3;
  const stride = opts.stride ?? 1;
  const reorientTop = opts.reorientTop ?? beam;
  const faceFloor = opts.faceFloor ?? Infinity;
  const macros = opts.macros ?? true;
  const own = (opts.algs ?? []).map(parseAlg);
  const indirectCost = opts.indirectCost ?? 0.25;
  const sameFaceGapMs = opts.sameFaceGapMs ?? 0;
  const llTrack = opts.llTrack ?? false;
  const trackStepCost = opts.trackStepCost ?? 0.15 * moveCost;
  const trackTop = opts.trackTop ?? 10;
  const minTurnGapMs = opts.minTurnGapMs ?? 0;
  const AXIS_OF: Record<string, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };
  const SIDE_OF: Record<string, 0 | 1> = { U: 0, D: 1, R: 0, L: 1, F: 0, B: 1 };
  const wasteCost = opts.wasteCost ?? 0, runWindowMs = opts.runWindowMs ?? 1000;
  const qtOf = (a: number) => (a === 2 ? 2 : 1);
  const minQt = (n: number) => [0, 1, 2, 1][((n % 4) + 4) % 4]!;
  /** The run after turning m at time t, and the extra waste cost it adds. */
  const nextRun = (run: Hyp['run'], m: Move, t: number): [Hyp['run'], number] => {
    const axis = AXIS_OF[m.family]!, side = SIDE_OF[m.family]!;
    const amt = m.amount === 2 ? 2 : m.amount;
    if (!wasteCost || !run || run.axis !== axis || t - run.t0 > runWindowMs) {
      const net: [number, number] = [0, 0]; net[side] = amt;
      return [{ axis, t0: t, qt: qtOf(m.amount), net, waste: 0 }, 0];
    }
    const net: [number, number] = [run.net[0], run.net[1]]; net[side] += amt;
    const qt = run.qt + qtOf(m.amount), waste = qt - minQt(net[0]) - minQt(net[1]);
    return [{ axis, t0: run.t0, qt, net, waste }, wasteCost * Math.max(0, waste - run.waste)];
  };
  const letterOf = Object.fromEntries(Object.entries(scheme).map(([face, col]) => [col, face])) as Record<string, Face>;

  // Per observation: list of (camera facelet index, expected letter, weight, score per face letter or null).
  // The last field numbers the side within the frame, so a side's total can be floored.
  type Item = [number, number, number, Float64Array | null, number];
  const motionWeight = opts.motionWeight ?? 0, motionFloor = opts.motionFloor ?? 0.02, motionPrior = opts.motionPrior ?? 0.2;
  const motionWindow = opts.motionWindow ?? 2;
  const motionDrop = opts.motionDrop ?? 0.5;
  const slabs = observations.map((o) => (motionWeight && o.motion ? slabProbs(o.motion) : null));
  /** Per frame: strongest evidence per camera slab (9) and direction (+, -) within the window, or null. */
  const motionAt = (i: number): Float64Array | null => {
    if (!motionWeight) return null;
    let q: Float64Array | null = null;
    for (let j = i - motionWindow; j <= i + motionWindow; j++) {
      const p = slabs[j];
      if (!p) continue;
      q ??= new Float64Array(18);
      for (let k = 0; k < 18; k++) q[k] = Math.max(q[k]!, p[k]!);
    }
    return q;
  };
  const frames = observations.map((o, i) => [o, i] as const).filter(([, i]) => i % stride === 0).map(([o, i]) => {
    const motion = motionAt(i);
    const items: Item[] = [];
    // With turn-reader cues, stickers on a slab that is visibly turning are dropped and the rest of
    // the view is kept (the still part of the cube); without cues, mid-turn frames are skipped.
    const own = slabs[i];
    const moving = own ? movingFacelets(own, motionDrop) : null;
    if (o.cubeFound && (!o.midTurn || (moving && moving.size))) {
      for (const [si, s] of o.sides.entries()) {
        const fi = FACES.indexOf(SIDE_FACE[s.side]!);
        s.stickers.forEach((r, i) => {
          if (!r.color) return;
          if (moving?.has(fi * 9 + i)) return;
          let soft: Float64Array | null = null;
          if (opts.soft && r.probs) {
            // Indexed by char code of the face letter the hypothesis shows.
            soft = new Float64Array(128);
            for (const [col, face] of Object.entries(letterOf)) {
              const pr = r.probs[col as keyof typeof r.probs] ?? 0;
              soft[face.charCodeAt(0)] = Math.max(-3, Math.min(1.5, Math.log(6 * pr + 1e-6)));
            }
          }
          items.push([fi * 9 + i, letterOf[r.color]!.charCodeAt(0), 0.3 + 0.7 * r.confidence, soft, si]);
        });
      }
    }
    return { tMs: o.tMs, items, motion, pose: opts.poseOrientations ? (o as FrameObservation & { orientationTrack?: {idx:number;cost:number[]} }).orientationTrack : undefined };
  });
  /** Cost of a fixed-frame turn seen from orientation rot, given the frame's motion evidence. */
  const turnCost = (m: Move, rot: number, motion: Float64Array | null) => {
    if (!motion) return moveCost;
    const [k, dir] = cameraSlab(cameraMove(m, rot));
    const q = dir === 0 ? Math.max(motion[2 * k]!, motion[2 * k + 1]!) : motion[2 * k + (dir > 0 ? 0 : 1)]!;
    return moveCost - motionWeight * Math.log((q + motionFloor) / motionPrior);
  };

  let orientationCost: number[] | undefined;
  const scoreAt = (facelets: string, rot: number, items: Item[]) => {
    const p = CAM[rot]!;
    let s = 0, side = 0, cur = -1;
    for (const [j, l, w, soft, si] of items) {
      if (si !== cur) { s += Math.max(side, -faceFloor); side = 0; cur = si; }
      const c = facelets.charCodeAt(p[j]!);
      side += soft ? soft[c]! : c === l ? w : -w;
    }
    return s + Math.max(side, -faceFloor) - (orientationCost?.[rot] ?? 0);
  };
  const bestRot = (facelets: string, items: Item[]) => {
    let best = 0;
    let bs = -Infinity;
    for (let c = 0; c < 24; c++) {
      const s = scoreAt(facelets, c, items);
      if (s > bs) [bs, best] = [s, c];
    }
    return [best, bs] as const;
  };

  const start = fromFacelets(applyMoves(SOLVED_FACELETS, parseAlg(scramble)));
  const startF = toFacelets(start);
  let hyps: Hyp[] = [];
  const log: string[] = [];
  // Free start: the recording may begin before the solve (scrambling, inspection
  // handling), so the scrambled state may be entered at any frame; frames before
  // that are not scored. Free end: once solved, later frames are not scored.
  let waitScore = 0;
  const nAlt = opts.alternatives ?? 0;
  let finished: Hyp[] = [];
  const finish = (h: Hyp) => {
    if (!nAlt) return;
    finished.push(h);
    if (finished.length > 8 * nAlt + 1000) finished = topK(finished, 4 * nAlt + 200);
  };
  for (const fr of frames) {
    orientationCost = fr.pose?.cost;
    const next = new Map<string, Hyp>();
    const push = (h: Hyp) => {
      const k = h.facelets + h.rot + (h.done ? 'd' : '') + (h.track ? `|${h.track.id}|${h.track.pos}` : '');
      const prev = next.get(k);
      if (!prev || h.score > prev.score) next.set(k, h);
    };
    if (fr.items.length) {
      const [rot, s] = bestRot(startF, fr.items);
      push({ state: start, facelets: startF, rot, score: waitScore + s, parent: null, move: null, tMs: fr.tMs });
    }
    for (const h of hyps) {
      if (h.done) {
        push(h);
        continue;
      }
      if (h.track) {
        // Committed algorithm: stay, or advance one or two of its steps; nothing else.
        const view = (f: string, rot: number) => (h.track!.free && fr.items.length ? bestRot(f, fr.items) : ([rot, scoreAt(f, rot, fr.items)] as const));
        { const [rot, sc] = view(h.facelets, h.rot); push({ ...h, rot, score: h.score + sc }); }
        let cur: Hyp = h;
        for (let a = 1; a <= 2 && h.track.pos + a <= h.track.steps.length; a++) {
          const step = h.track.steps[h.track.pos + a - 1]!;
          const state = applyMoves(cur.state, step);
          const facelets = toFacelets(state);
          const pos = h.track.pos + a, doneAlg = pos === h.track.steps.length;
          const node: Hyp = { state, facelets, rot: cur.rot, score: cur.score - trackStepCost, parent: cur, move: step[step.length - 1]!, moves: step.length > 1 ? step : undefined, tMs: fr.tMs, track: doneAlg ? undefined : { ...h.track, pos } };
          const [rot, sc] = view(facelets, node.rot);
          const child: Hyp = { ...node, rot, score: node.score + sc };
          if (isSolved(facelets)) { push({ ...child, done: true }); finish({ ...child, done: true }); }
          push(child);
          cur = node; // the second step chains from the first (scored once, at the end)
        }
        continue;
      }
      // Consider a measured regrip before scoring the turn, not after beam pruning.
      const observedRot = fr.pose?.idx ?? h.rot;
      for (let view = 0; view < (observedRot === h.rot ? 1 : 2); view++) {
        const rot = view ? observedRot : h.rot;
        const switched = view ? reorientCost : 0;
        push({ ...h, rot, score: h.score - switched + scoreAt(h.facelets, rot, fr.items) });
        for (const m of FACE_MOVES) {
          if (sameFaceGapMs && h.move && h.move.family === m.family && (h.move.amount + m.amount) % 4 === 0 && fr.tMs - h.tMs < sameFaceGapMs) continue;
          if (minTurnGapMs && h.move && AXIS_OF[h.move.family] !== AXIS_OF[m.family] && fr.tMs - h.tMs < minTurnGapMs) continue;
          const state = applyMove(h.state, m);
          const facelets = toFacelets(state);
          const [run, waste] = nextRun(h.run, m, fr.tMs);
          const child: Hyp = { state, facelets, rot, score: h.score - switched - turnCost(m, rot, fr.motion) - waste + scoreAt(facelets, rot, fr.items), parent: h, move: m, tMs: fr.tMs, run };
          if (isSolved(facelets)) {
            // A finished branch: keep it, stop scoring later frames.
            push({ ...child, done: true });
            finish({ ...child, done: true });
          }
          push(child);
        }
      }
    }
    // Last-layer algorithms as single steps, for the leading hypotheses with F2L solved.
    if (macros && llTrack) {
      for (const h of hyps.slice(0, trackTop)) {
        if (h.done || h.track) continue;
        for (const m of lastLayerMacros(h.facelets, own)) {
          const steps = macroSteps(m.moves);
          if (!steps.length) continue;
          const cost = (2 * m.steps + (m.direct ? 0 : indirectCost)) * moveCost;
          const free = m.moves.some((x) => !['U', 'D', 'R', 'L', 'F', 'B'].includes(x.family));
          const id = steps.map((st) => st.map((x) => `${x.family}${x.amount}`).join('')).join(' ');
          // Starts now; its first turn can come from the next frame on.
          push({ ...h, score: h.score - cost + scoreAt(h.facelets, h.rot, fr.items), track: { id, steps, pos: 0, free, name: m.name } });
        }
      }
    } else if (macros) {
      for (const h of hyps.slice(0, 50)) {
        if (h.done) continue;
        for (const m of lastLayerMacros(h.facelets, own)) {
          const cost = (2 * m.steps + (m.direct ? 0 : indirectCost)) * moveCost;
          const child: Hyp = { state: fromFacelets(m.facelets), facelets: m.facelets, rot: h.rot, score: h.score - cost + scoreAt(m.facelets, h.rot, fr.items), parent: h, move: null, macro: m, tMs: fr.tMs };
          if (isSolved(m.facelets)) { push({ ...child, done: true }); finish({ ...child, done: true }); }
          push(child);
        }
      }
    }
    let list = topK([...next.values()], beam);
    // Re-orientation for the leaders (the camera view of the same state changed).
    if (fr.items.length) {
      const extra: Hyp[] = [];
      for (const h of list.slice(0, Math.min(reorientTop, list.length))) {
        const [rot, s] = bestRot(h.facelets, fr.items);
        const cur = scoreAt(h.facelets, h.rot, fr.items);
        if (rot !== h.rot && s - cur > reorientCost) extra.push({ ...h, rot, score: h.score - reorientCost + (s - cur) });
      }
      if (extra.length) {
        for (const e of extra) push(e);
        list = topK([...next.values()], beam);
      }
    }
    hyps = list;
  }
  // End constraint: prefer solved hypotheses.
  const solved = hyps.filter((h) => h.done || isSolved(h.facelets));
  const end = (solved.length ? solved : hyps)[0];
  if (!end) {
    // Don't hand the last-layer fitter a fabricated path when no frame could seed the search.
    return { moves: [], states: [], solved: false, log: [...log, 'no usable sticker observations'], score: -Infinity,
      ...(nAlt ? { alternatives: [] } : {}) };
  }
  if (!solved.length) log.push('no hypothesis ended solved');
  const { moves, states } = pathOf(end);
  const out: DecodeOutput = { moves, states, solved: solved.length > 0, log, score: end.score };
  if (nAlt) {
    const key = (ms: DecodeOutput['moves']) => ms.map((m) => `${m.move.family}${m.move.amount}`).join(' ');
    const seen = new Set([key(moves)]);
    out.alternatives = [];
    for (const h of topK(finished, Math.min(finished.length, 20 * nAlt))) {
      if (out.alternatives.length >= nAlt) break;
      const p = pathOf(h);
      const k = key(p.moves);
      if (seen.has(k)) continue;
      seen.add(k);
      out.alternatives.push({ moves: p.moves, score: h.score });
    }
  }
  return out;
}

/** Moves and (deduplicated) states from the start to a hypothesis. */
function pathOf(end: Hyp): { moves: DecodeOutput['moves']; states: string[] } {
  const moves: DecodeOutput['moves'] = [];
  const states: string[] = [];
  for (let h: Hyp | null = end; h; h = h.parent) {
    states.push(h.facelets);
    if (h.moves) for (let i = h.moves.length - 1; i >= 0; i--) moves.push({ move: h.moves[i]!, tMs: h.tMs, rot: h.rot });
    else if (h.move) moves.push({ move: h.move, tMs: h.tMs, rot: h.rot });
    if (h.macro) {
      // Rotations into and out of the last-layer view are bookkeeping, not turns: not shown.
      const n = h.macro.moves.length, k = h.macro.shown.length, pre = (n - k) / 2;
      for (let i = n - 1; i >= 0; i--) moves.push({ move: h.macro.moves[i]!, tMs: h.tMs, rot: h.rot, shown: i >= pre && i < pre + k ? h.macro.shown[i - pre]! : null });
    }
  }
  moves.reverse();
  states.reverse();
  // Collapse repeated states left by "stay" steps.
  return { moves, states: states.filter((s, i) => i === 0 || s !== states[i - 1]) };
}

/**
 * A fixed-frame face turn as the solver sees it: the camera side that shows the turned face
 * (front faces the camera), same direction since rotations keep handedness.
 */
export function cameraMove(move: Move, rot: number): Move {
  const centre = FACES.indexOf(move.family as Face) * 9 + 4;
  const j = CAM[rot]!.indexOf(centre);
  return { ...move, family: FACES[Math.floor(j / 9)]! as MoveFamily };
}

const AXES = ['x', 'y', 'z'] as const;
const SLABS = ['neg', 'mid', 'pos'] as const;

/** Motion cues as 18 numbers: per camera slab (axis * 3 + neg/mid/pos), evidence for + then -. */
function slabProbs(cues: NonNullable<FrameObservation['motion']>): Float64Array {
  const q = new Float64Array(18);
  for (const c of cues) {
    for (const l of c.layers) {
      const k = AXES.indexOf(c.axis) * 3 + SLABS.indexOf(l);
      const j = 2 * k + (c.direction > 0 ? 0 : 1);
      q[j] = Math.max(q[j]!, c.confidence);
    }
  }
  return q;
}

/** Camera slab (axis * 3 + neg/mid/pos) of a camera-frame face turn, and its direction about +axis (0 = half turn). */
export function cameraSlab(m: Move): [number, number] {
  const spec: Record<string, [number, number]> = { R: [0, 1], L: [0, -1], U: [1, 1], D: [1, -1], F: [2, 1], B: [2, -1] };
  const [axis, sign] = spec[m.family]!;
  // Clockwise looking at the face is negative about the outward normal.
  const dir = m.amount === 2 ? 0 : -sign * m.amount;
  return [axis * 3 + (sign + 1), dir];
}

const SLAB_FAMILY: MoveFamily[] = ['L', 'M', 'R', 'D', 'E', 'U', 'B', 'S', 'F'];
/** Camera facelets that move when each camera slab turns. */
const SLAB_FACELETS: Set<number>[] = SLAB_FAMILY.map((f) => {
  const src = faceletPermutation(f, 1);
  const set = new Set<number>();
  src.forEach((j, i) => { if (j !== i) set.add(i); });
  return set;
});

function movingFacelets(q: Float64Array, min: number): Set<number> {
  const out = new Set<number>();
  for (let k = 0; k < 9; k++) if (Math.max(q[2 * k]!, q[2 * k + 1]!) > min) for (const j of SLAB_FACELETS[k]!) out.add(j);
  return out;
}
