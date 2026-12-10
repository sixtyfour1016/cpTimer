/**
 * Scramble check: before a solve, is the cube in front of the camera really in the scrambled state?
 *
 * The cube is held still and turned in the hand to show its faces. Each frame is matched to the expected
 * scrambled state under all 24 ways of holding it (the best fit says which way it is held), and each
 * reading becomes a vote for the colour of one fixed-frame sticker. Votes add up over frames, so a
 * misread in one frame is outvoted, and faces seen at a steep angle (more misreads) count for less.
 *
 * The result says which faces are confirmed, which still need showing, which stickers disagree, and,
 * when the cube is wrong, the likeliest scramble mistake (a move skipped, turned the wrong amount, or an
 * extra turn at the end) with the turns that fix it.
 *
 * When the vision gives each sticker's measured colour (`lab`, CIELAB), the check also works on relative
 * colour: in every frame it learns what each colour looks like under that light from the stickers expected
 * to have it (centres count most), scores each sticker against those, and weighs "the scramble is correct"
 * against every single scramble mistake and a catch-all "wrong some other way". The result then carries a
 * probability that the scramble is right; at 95% it is called right. No exact colour reading is needed:
 * orange that looks yellowish is fine as long as it looks more like the other orange stickers than the yellow
 * ones.
 *
 * Usage: let s = startScrambleCheck(scramble); for each frame s = addScrambleFrame(s, obs); checkScramble(s).
 */
import { FACES, SOLVED_FACELETS, WCA_SCHEME, type ColorLabel, type ColorScheme, type Face, type FrameObservation, type Move, type MoveAmount } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, parseAlg, simplify } from '@cube/engine';
import { CAM } from './decode.js';

const SIDE_INDEX: Record<string, number> = { up: 0, right: 1, front: 2, down: 3, left: 4, back: 5 };
const N = 54;

export interface ScrambleCheckOptions {
  scheme?: ColorScheme;
  /** Readings below this confidence are ignored (default 0.5). */
  minConfidence?: number;
  /** A frame is used only if its best way of holding beats the second best by this much (default 3 stickers). */
  orientationMargin?: number;
  /** Vote weight a sticker needs before it counts as seen (default 2.5, about three clear frames). */
  minWeight?: number;
  /** Share of a sticker's votes its top colour needs before it can be called a mismatch (default 0.6). */
  minShare?: number;
  /** Relative-colour mode: P(correct) at or above which the scramble is called right (default 0.95). */
  okAt?: number;
  /** Relative-colour mode: P(correct) at or below which it is called wrong (default 0.05). */
  wrongAt?: number;
}

/** A way the scramble could have gone wrong (one mistake), with the state it leaves. */
interface Candidate {
  kind: ScrambleDiagnosis['kind'];
  /** 0-based index of the scramble move concerned. */
  k: number;
  description: string;
  done: Move[];
  facelets: string;
}

export interface ScrambleCheckState {
  scramble: string;
  /** Expected fixed-frame facelets (URFDLB letters). */
  expected: string;
  /** Vote weight per fixed facelet (54) and face letter (6, in FACES order). */
  votes: Float64Array;
  framesUsed: number;
  framesSkipped: number;
  /** Relative-colour evidence: summed log-likelihood per fixed facelet (54) and face letter (6). */
  ll: Float64Array;
  /** Frames in which each fixed facelet's colour was measured. */
  measured: Float64Array;
  candidates: Candidate[];
  opts: Required<Omit<ScrambleCheckOptions, 'scheme'>> & { scheme: ColorScheme };
}

export interface StickerMismatch {
  /** Fixed-frame facelet index 0..53 (URFDLB net, see contracts). */
  facelet: number;
  /** The face it is on, named by its centre colour, and its position 0..8 on that face. */
  faceColor: ColorLabel;
  position: number;
  expected: ColorLabel;
  seen: ColorLabel;
  /** Share of the votes for `seen` (0..1). */
  share: number;
  /**
   * The pair is one cameras often confuse (white/blue, yellow/green, green/blue, orange/red) or the face's
   * centre reads the same wrong colour: probably a misread, not a wrong cube.
   */
  likelyMisread: boolean;
}

export interface ScrambleDiagnosis {
  /** Plain description, e.g. "move 7 (R2) was turned as R". */
  description: string;
  kind: 'skipped' | 'wrong-amount' | 'extra-turn';
  /** 1-based index of the scramble move concerned (extra-turn: after the last move). */
  moveIndex: number;
  /** Turns that take the cube from its current state to the correct scramble. */
  fix: string;
  /** How many more votes this explanation fits than the correct scramble. */
  gain: number;
  /** Disagreeing stickers this explanation leaves unexplained. */
  residual: number;
}

export interface ScrambleCheckResult {
  /**
   * ok: every sticker seen and all match. wrong: clearly different colours in two or more places, or a
   * single scramble mistake explains what is seen. unsure: some stickers disagree but look like misreads
   * (easily confused colours); show those faces straight on. incomplete: no disagreement yet, some stickers
   * not seen enough.
   */
  status: 'ok' | 'wrong' | 'unsure' | 'incomplete';
  /** Per face (by centre colour): stickers seen (0..9) and whether all seen ones match. */
  faces: { color: ColorLabel; seen: number; matches: boolean }[];
  /** Faces still to show, by centre colour. */
  showNext: ColorLabel[];
  mismatches: StickerMismatch[];
  diagnosis: ScrambleDiagnosis | null;
  framesUsed: number;
  /** Probability the scramble is correct (relative-colour mode only; null without measured colours). */
  probability: number | null;
}

const AMOUNTS: MoveAmount[] = [1, -1, 2];

/** Every single scramble mistake: a move skipped, a move turned the wrong amount, or one extra turn at the end. */
function candidatesFor(scramble: string): Candidate[] {
  const moves = parseAlg(scramble);
  const out: Candidate[] = [];
  const add = (done: Move[], kind: Candidate['kind'], k: number, description: string) =>
    out.push({ kind, k, description, done, facelets: applyMoves(SOLVED_FACELETS, done) });
  moves.forEach((m, k) => {
    const name = formatAlg([m]);
    add([...moves.slice(0, k), ...moves.slice(k + 1)], 'skipped', k, `move ${k + 1} (${name}) was skipped`);
    for (const amount of AMOUNTS) {
      if (amount === m.amount) continue;
      const d: Move = { family: m.family, amount };
      add([...moves.slice(0, k), d, ...moves.slice(k + 1)], 'wrong-amount', k, `move ${k + 1} (${name}) was turned as ${formatAlg([d])}`);
    }
  });
  for (const family of ['U', 'D', 'R', 'L', 'F', 'B'] as const) {
    for (const amount of AMOUNTS) {
      const x: Move = { family, amount };
      add([...moves, x], 'extra-turn', moves.length, `an extra ${formatAlg([x])} after the scramble`);
    }
  }
  return out;
}

/** Turns that take the cube from a candidate's state to the correct scramble (simplified, verified). */
function fixFor(scramble: string, expected: string, c: Candidate): string {
  const moves = parseAlg(scramble);
  const after = moves.slice(c.k + 1);
  const fixMoves = c.kind === 'extra-turn' ? invertAlg(c.done.slice(moves.length)) : [...invertAlg(after), ...invertAlg(c.done.slice(c.k, c.k + (c.kind === 'skipped' ? 0 : 1))), moves[c.k]!, ...after];
  const fix = simplify(fixMoves);
  if (applyMoves(c.facelets, fix) !== expected) throw new Error('scrambleCheck: fix does not reach the scramble');
  return formatAlg(fix);
}

export function startScrambleCheck(scramble: string, options: ScrambleCheckOptions = {}): ScrambleCheckState {
  return {
    scramble,
    expected: applyMoves(SOLVED_FACELETS, parseAlg(scramble)),
    votes: new Float64Array(N * 6),
    framesUsed: 0,
    framesSkipped: 0,
    ll: new Float64Array(N * 6),
    measured: new Float64Array(N),
    candidates: candidatesFor(scramble),
    opts: {
      okAt: options.okAt ?? 0.95,
      wrongAt: options.wrongAt ?? 0.05,
      scheme: options.scheme ?? WCA_SCHEME,
      minConfidence: options.minConfidence ?? 0.5,
      orientationMargin: options.orientationMargin ?? 3,
      minWeight: options.minWeight ?? 2.5,
      minShare: options.minShare ?? 0.6,
    },
  };
}

/** Steeply seen faces are misread far more often (measured on real video), so they vote less. */
function viewWeight(view: number | undefined): number {
  if (view === undefined) return 1;
  return view >= 0.7 ? 1 : view >= 0.5 ? 0.4 : 0.15;
}

/** Adds one frame's readings. Returns a new state; mid-turn frames and frames with an unclear hold are skipped. */
export function addScrambleFrame(state: ScrambleCheckState, obs: FrameObservation): ScrambleCheckState {
  const { scheme, minConfidence, orientationMargin } = state.opts;
  const letterOf = Object.fromEntries(Object.entries(scheme).map(([face, col]) => [col, face])) as Record<ColorLabel, Face>;
  const items: [number, number, number][] = []; // camera facelet, face letter index, weight
  const labs: [number, Lab, number][] = []; // camera facelet, measured colour, detector label (face index, -1 none)
  if (obs.cubeFound && !obs.midTurn) {
    for (const s of obs.sides) {
      const vw = viewWeight((s as { view?: number }).view);
      s.stickers.forEach((r, i) => {
        const lab = (r as { lab?: Lab }).lab;
        if (lab && vw >= TUNE.minView) labs.push([SIDE_INDEX[s.side]! * 9 + i, lab, r.color ? FACES.indexOf(letterOf[r.color]!) : -1]);
        if (!r.color || r.confidence < minConfidence) return;
        items.push([SIDE_INDEX[s.side]! * 9 + i, FACES.indexOf(letterOf[r.color]!), r.confidence * vw]);
      });
    }
  }
  if (!items.length) return { ...state, framesSkipped: state.framesSkipped + 1 };
  // Which way is the cube held? Best agreement with the expected state, with a clear margin.
  let best = -1, bs = -Infinity, second = -Infinity;
  for (let c = 0; c < 24; c++) {
    const cam = CAM[c]!;
    let sc = 0;
    for (const [j, l, w] of items) sc += state.expected[cam[j]!] === FACES[l] ? w : -w;
    if (sc > bs) { second = bs; bs = sc; best = c; } else if (sc > second) second = sc;
  }
  if (bs - second < orientationMargin * 0.5) return { ...state, framesSkipped: state.framesSkipped + 1 };
  const votes = state.votes.slice();
  const cam = CAM[best]!;
  for (const [j, l, w] of items) votes[cam[j]! * 6 + l]! += w;
  const next = { ...state, votes, framesUsed: state.framesUsed + 1 };
  // For colour evidence the hold must come from the centres alone: matching the whole expected state would
  // pull the readings towards whatever scramble is being checked, right or wrong.
  const hold = holdFromCentres(items, scheme);
  if (labs.length >= 6 && hold >= 0) addColourEvidence(next, labs.map(([j, lab, l]) => [CAM[hold]![j]!, lab, l]));
  return next;
}

/**
 * The way the cube is held, from the centre stickers' labels only (centres never move), or -1 when the
 * centres seen don't settle it (one centre, or labels that contradict). A pair cameras confuse counts weakly.
 */
function holdFromCentres(items: [number, number, number][], scheme: ColorScheme): number {
  const centres = items.filter(([j]) => j % 9 === 4);
  if (centres.length < 2) return -1;
  let best = -1, bs = -Infinity, second = -Infinity;
  for (let c = 0; c < 24; c++) {
    let sc = 0;
    for (const [j, l, w] of centres) {
      const truth = SOLVED_FACELETS[CAM[c]![j]!] as Face, read = FACES[l]!;
      sc += truth === read ? w : CONFUSABLE.has(scheme[truth] + scheme[read]) ? -0.3 * w : -w;
    }
    if (sc > bs) { second = bs; bs = sc; best = c; } else if (sc > second) second = sc;
  }
  return bs - second >= 0.8 ? best : -1;
}

type Lab = [number, number, number];
/**
 * Tuning, measured on the dataset's inspection footage (tools/realvideo/scramblecheck-lab.ts).
 * minView: colours count only from faces seen at least this squarely (view weight).
 * costCap: most one reading can count against a colour (glare, fingers, edges).
 * maxFrames: still frames are far from independent, so a sticker's evidence counts as at most this many frames.
 * labelMiss / labelConfusable: what the detector's label adds against a colour it did not name (a pair cameras
 * confuse, such as orange and yellow, counts for less).
 * repaint, otherCost: the catch-all "wrong some other way" pays this per sticker it repaints, plus once.
 * ruleOut: a single mistake counts as ruled out once it fits this much worse (log-likelihood) than the correct
 * scramble; "right" needs every one ruled out, so a mistake hidden on faces not yet shown can't slip through.
 */
export const SCRAMBLE_CHECK_TUNING = { minView: 0.4, costCap: 4, maxFrames: 2, labelMiss: 2, labelConfusable: 0.5, repaint: 5, otherCost: 5, priorCorrect: 0.7, priorOther: 0.05, ruleOut: 3 };
const TUNE = SCRAMBLE_CHECK_TUNING;
/** Lightness varies with shading across faces, so it counts half as much as hue. */
const dist2 = (p: Lab, q: Lab) => 0.25 * (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2; };
/** Rough sticker colours in daylight, only for a colour with no reference sticker in the frame. */
const TYPICAL: Record<ColorLabel, Lab> = { W: [92, 0, 2], Y: [85, -5, 75], G: [55, -50, 35], B: [40, 10, -45], R: [45, 60, 40], O: [62, 40, 62] };

/**
 * One frame's colour evidence (mutates `state.ll` and `state.measured`, which `addScrambleFrame` has just
 * copied). Each colour's look in this frame comes from the stickers the correct scramble puts there (median,
 * centres three times over), so a single mistake can't shift it far.
 */
function addColourEvidence(state: ScrambleCheckState, labs: [number, Lab, number][]): void {
  const { scheme } = state.opts;
  const groups: Lab[][] = FACES.map(() => []);
  for (const [f, lab] of labs) {
    const l = FACES.indexOf(state.expected[f] as Face);
    for (let r = f % 9 === 4 ? 3 : 1; r > 0; r--) groups[l]!.push(lab);
  }
  const means: (Lab | null)[] = groups.map((g) => (g.length ? [0, 1, 2].map((c) => median(g.map((x) => x[c]!))) as Lab : null));
  const d2s: number[] = [];
  for (const [f, lab] of labs) d2s.push(dist2(lab, means[FACES.indexOf(state.expected[f] as Face)]!));
  // Pooled spread: median squared distance of a 3-d Gaussian is about 2.37 sigma^2.
  const sigma2 = Math.max(36, median(d2s) / 2.37);
  // A colour with no reference sticker in view: its typical look, shifted by how this light shifts the others.
  const present = means.flatMap((m, l) => (m ? [[m, TYPICAL[scheme[FACES[l]!]]] as const] : []));
  const shift = [0, 1, 2].map((c) => present.reduce((s, [m, t]) => s + m[c]! - t[c]!, 0) / present.length);
  const ref = means.map((m, l) => m ?? (TYPICAL[scheme[FACES[l]!]].map((v, c) => v + shift[c]!) as Lab));
  for (const [f, lab, label] of labs) {
    const costs = ref.map((m, l) => {
      let c = (0.5 * dist2(lab, m)) / (means[l] ? sigma2 : Math.max(sigma2 * 4, 144));
      if (label >= 0 && label !== l) c += CONFUSABLE.has(scheme[FACES[label]!] + scheme[FACES[l]!]) ? TUNE.labelConfusable : TUNE.labelMiss;
      return -Math.min(TUNE.costCap, c);
    });
    const top = Math.max(...costs);
    costs.forEach((c, l) => { state.ll[f * 6 + l]! += c - top; });
    state.measured[f]! += 1;
  }
}

/** Frames needed before a scramble can be called right. */
const MIN_FRAMES_OK = 3;

interface ColourVerdict { probability: number; best: Candidate | null; bestP: number; otherP: number; scaled: Float64Array; unruled: Candidate[] }

function colourVerdict(state: ScrambleCheckState): ColourVerdict {
  const scaled = new Float64Array(N * 6);
  for (let f = 0; f < N; f++) {
    const k = state.measured[f]! ? Math.min(1, TUNE.maxFrames / state.measured[f]!) : 0;
    for (let l = 0; l < 6; l++) scaled[f * 6 + l] = state.ll[f * 6 + l]! * k;
  }
  const score = (facelets: string) => { let s = 0; for (let f = 0; f < N; f++) s += scaled[f * 6 + FACES.indexOf(facelets[f] as Face)]!; return s; };
  const base = score(state.expected);
  // "Wrong some other way": repaint any sticker whose colour fits another colour by more than `repaint`.
  let other = -TUNE.otherCost;
  for (let f = 0; f < N; f++) {
    const e = FACES.indexOf(state.expected[f] as Face);
    let alt = -Infinity;
    for (let l = 0; l < 6; l++) if (l !== e) alt = Math.max(alt, scaled[f * 6 + l]!);
    other += Math.max(0, alt - scaled[f * 6 + e]! - TUNE.repaint);
  }
  const each = (1 - TUNE.priorCorrect - TUNE.priorOther) / state.candidates.length;
  // log posterior weights relative to the correct scramble
  const lw = [Math.log(TUNE.priorCorrect), Math.log(TUNE.priorOther) + other, ...state.candidates.map((c) => Math.log(each) + score(c.facelets) - base)];
  const top = Math.max(...lw);
  const w = lw.map((x) => Math.exp(x - top));
  const z = w.reduce((a, b) => a + b, 0);
  let bi = -1;
  for (let i = 2; i < w.length; i++) if (bi < 0 || w[i]! > w[bi]!) bi = i;
  const unruled = state.candidates.filter((c) => score(c.facelets) > base - TUNE.ruleOut);
  return { unruled, probability: w[0]! / z, otherP: w[1]! / z, best: bi >= 0 ? state.candidates[bi - 2]! : null, bestP: bi >= 0 ? w[bi]! / z : 0, scaled };
}

/** Votes that support a candidate state (seen stickers only). */
function support(votes: Float64Array, facelets: string): number {
  let s = 0;
  for (let f = 0; f < N; f++) s += votes[f * 6 + FACES.indexOf(facelets[f] as Face)]!;
  return s;
}

/** The likeliest single scramble mistake by votes, if it explains them better than the correct scramble. */
function diagnose(state: ScrambleCheckState): (ScrambleDiagnosis & { facelets: string }) | null {
  const base = support(state.votes, state.expected);
  let best: Candidate | null = null, bestGain = 0;
  for (const c of state.candidates) {
    const gain = support(state.votes, c.facelets) - base;
    if (!best || gain > bestGain) { best = c; bestGain = gain; }
  }
  if (!best) return null;
  return { description: best.description, kind: best.kind, moveIndex: best.k + 1, fix: fixFor(state.scramble, state.expected, best), gain: bestGain, residual: 0, facelets: best.facelets };
}

const CONFUSABLE = new Set(['WB', 'BW', 'YG', 'GY', 'GB', 'BG', 'OR', 'RO']);

export function checkScramble(state: ScrambleCheckState): ScrambleCheckResult {
  if (state.measured.some((n) => n > 0)) return checkByColour(state);
  const { scheme, minWeight, minShare } = state.opts;
  // Per sticker: is it seen, and which colour does it clearly show (null if no clear winner)?
  const seen = new Array<boolean>(N).fill(false);
  const shows: (Face | null)[] = new Array(N).fill(null);
  const share = new Float64Array(N);
  for (let f = 0; f < N; f++) {
    let total = 0, top = 0, topL = 0;
    for (let l = 0; l < 6; l++) {
      const v = state.votes[f * 6 + l]!;
      total += v;
      if (v > top) { top = v; topL = l; }
    }
    if (total < minWeight) continue;
    seen[f] = true;
    share[f] = top / total;
    if (share[f]! >= minShare) shows[f] = FACES[topL]!;
  }
  const isCentre = (f: number) => f % 9 === 4;
  const mismatches: StickerMismatch[] = [];
  for (let f = 0; f < N; f++) {
    const exp = state.expected[f] as Face, got = shows[f];
    if (!got || got === exp || isCentre(f)) continue; // a centre cannot be out of place: a misread centre only informs the others
    const face = Math.floor(f / 9), centreShows = shows[face * 9 + 4];
    const centreSaysMisread = centreShows !== null && centreShows !== state.expected[face * 9 + 4] && centreShows === got && exp === state.expected[face * 9 + 4];
    mismatches.push({
      facelet: f, faceColor: scheme[state.expected[face * 9 + 4] as Face], position: f % 9, expected: scheme[exp], seen: scheme[got], share: share[f]!,
      likelyMisread: centreSaysMisread || CONFUSABLE.has(scheme[exp] + scheme[got]),
    });
  }
  const faces = FACES.map((_, i) => {
    const ids = Array.from({ length: 9 }, (_, p) => i * 9 + p);
    return { color: scheme[state.expected[i * 9 + 4] as Face], seen: ids.filter((f) => seen[f]).length, matches: !mismatches.some((m) => Math.floor(m.facelet / 9) === i) };
  });
  const showNext = faces.filter((f) => f.seen < 9).map((f) => f.color);
  let diagnosis: ScrambleDiagnosis | null = null;
  if (mismatches.length) {
    const d = diagnose(state);
    if (d && d.gain > 0) {
      const residual = Array.from({ length: N }, (_, f) => f).filter((f) => shows[f] && !isCentre(f) && shows[f] !== d.facelets[f]).length;
      const { facelets: _f, ...rest } = d;
      diagnosis = { ...rest, residual };
    }
  }
  // Wrong: clearly different colours in two or more places, or a scramble mistake that explains what is seen.
  const hard = mismatches.filter((m) => !m.likelyMisread).length;
  const explained = diagnosis !== null && diagnosis.residual <= 1 && mismatches.length - diagnosis.residual >= 2;
  const status: ScrambleCheckResult['status'] = hard >= 2 || explained ? 'wrong' : mismatches.length ? 'unsure' : showNext.length ? 'incomplete' : 'ok';
  return { status, faces, showNext, mismatches, diagnosis: status === 'wrong' ? diagnosis : null, framesUsed: state.framesUsed, probability: null };
}

/** Relative-colour verdict: a probability, with "right" and "wrong" thresholds. */
function checkByColour(state: ScrambleCheckState): ScrambleCheckResult {
  const { scheme, okAt, wrongAt } = state.opts;
  const v = colourVerdict(state);
  const mismatches: StickerMismatch[] = [];
  for (let f = 0; f < N; f++) {
    if (f % 9 === 4 || !state.measured[f]) continue;
    const e = FACES.indexOf(state.expected[f] as Face);
    let alt = -1;
    for (let l = 0; l < 6; l++) if (l !== e && (alt < 0 || v.scaled[f * 6 + l]! > v.scaled[f * 6 + alt]!)) alt = l;
    const gap = v.scaled[f * 6 + alt]! - v.scaled[f * 6 + e]!;
    if (gap < 3) continue;
    const face = Math.floor(f / 9);
    mismatches.push({ facelet: f, faceColor: scheme[state.expected[face * 9 + 4] as Face], position: f % 9, expected: scheme[FACES[e]!], seen: scheme[FACES[alt]!], share: 1 / (1 + Math.exp(-gap)), likelyMisread: false });
  }
  const faces = FACES.map((_, i) => {
    const ids = Array.from({ length: 9 }, (_, p) => i * 9 + p);
    return { color: scheme[state.expected[i * 9 + 4] as Face], seen: ids.filter((f) => state.measured[f]! >= 2).length, matches: !mismatches.some((m) => Math.floor(m.facelet / 9) === i) };
  });
  // Faces still worth showing: where the mistakes not yet ruled out would differ from the scramble.
  const need = new Set<number>();
  for (const c of v.unruled) for (let f = 0; f < N; f++) if (c.facelets[f] !== state.expected[f] && state.measured[f]! < TUNE.maxFrames) need.add(Math.floor(f / 9));
  const showNext = [...need].sort().map((i) => scheme[state.expected[i * 9 + 4] as Face]);
  const p = v.probability;
  // One frame can be a lucky one: "right" needs the cube seen still in a few frames, and every single
  // scramble mistake ruled out.
  const enough = Math.max(...state.measured) >= MIN_FRAMES_OK && v.unruled.length === 0;
  const status: ScrambleCheckResult['status'] = p >= okAt && enough ? 'ok' : p <= wrongAt ? 'wrong' : mismatches.length ? 'unsure' : 'incomplete';
  let diagnosis: ScrambleDiagnosis | null = null;
  if (status === 'wrong' && v.best && v.bestP > v.otherP) {
    const residual = mismatches.filter((m) => v.best!.facelets[m.facelet] === state.expected[m.facelet]).length;
    diagnosis = { description: v.best.description, kind: v.best.kind, moveIndex: v.best.k + 1, fix: fixFor(state.scramble, state.expected, v.best), gain: Math.log(v.bestP / Math.max(1e-300, p)), residual };
  }
  return { status, faces, showNext, mismatches, diagnosis, framesUsed: state.framesUsed, probability: p };
}
