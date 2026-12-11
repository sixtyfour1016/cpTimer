import { Quaternion } from 'three';
import { FACES, SOLVED_FACELETS, type Face, type Move, type MoveFamily, type TimedMove } from '@cube/contracts';
import { applyMoves, classifyOll, classifyPll, fromFacelets, invertAlg, isRotation, isSolved, moveState, multiply, orientationOf, parseAlg, reframe, ROTATIONS, statesEqual, OLL_ALGS, PLL_ALGS } from '@cube/engine';
import { CAM, algSteps, cameraTimeline, rotationBetween, crossFaceOf, type DecodeOutput } from '@cube/decoder';
import { scrambledFacelets } from '@cube/timer';
import { DEFAULT_START, combine, gripOf, gripPose, inverse, nearestGrip, nearestGripWithTop, poseAt, regripTime, type Orientation, type PoseSample } from '../cube3d/pov.js';
import { solvePovTrack } from './camera-pose-track.js';

/** Immutable, fixed-frame transitions found by reconstruction; notation is derived separately. */
export interface CanonicalVideoPath {
  moves: DecodeOutput['moves'];
  states: string[];
  lastLayer?: DecodeOutput['lastLayer'];
  solved: boolean;
  /** The best known hold when the solve was originally reconstructed. */
  startGrip: number;
  /** The solver-up face in fixed-colour coordinates, derived from the known cross or explicit solve orientation. */
  referenceTop?: Face;
  /** This path is derived only from saved pre-canonical notation; older merge losses are unrecoverable. */
  origin?: 'saved-legacy-notation';
  /** Original confidence for each fixed-frame transition recovered from legacy timed notation. */
  legacyConfidence?: number[];
  /** Exact timer-relative start/end times for each recovered fixed-frame transition. */
  legacyIntervalsMs?: { startMs: number; endMs: number }[];
}

export interface RelabeledCanonicalPath {
  moves: TimedMove[];
  /** Optional conventional notation; separate from the move stream used to animate the saved cube pose. */
  notationMoves?: TimedMove[];
  /** True only when a known last-layer algorithm matched every saved transition and reliable pose evidence. */
  notationCandidateMatched?: boolean;
  /** True only when a known case algorithm replaced weak-pose notation, never a measured grip. */
  notationInferred?: boolean;
  replaySolved: boolean;
  /** Original fixed-frame transition times, in order; never rewritten by a POV edit. */
  canonicalTimesMs: number[];
  /** Fixed-frame transitions whose grip had to be carried because no stable pose was available. */
  poseFallbackMoveIndices: number[];
}

const FACE_INDEX: Record<Face, number> = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
const faceAt = (face: Face, grip: number): Face => FACES[Math.floor(CAM[grip]![FACE_INDEX[face] * 9 + 4]! / 9)]!;
const localFaceFor = (fixed: Face, grip: number): Face => FACES.find((face) => faceAt(face, grip) === fixed)!;
const invertAmount = (amount: Move['amount']): Move['amount'] => amount === 1 ? -1 : amount === -1 ? 1 : 2;
const OPPOSITE_FACE: Record<Face, Face> = { U: 'D', R: 'L', F: 'B', D: 'U', L: 'R', B: 'F' };
const axisFamily = (face: Face, kind: 'slice' | 'rotation'): MoveFamily => {
  if (kind === 'slice') return face === 'U' || face === 'D' ? 'E' : face === 'R' || face === 'L' ? 'M' : 'S';
  return face === 'U' || face === 'D' ? 'y' : face === 'R' || face === 'L' ? 'x' : 'z';
};
const sliceBase: Record<'M' | 'E' | 'S', Face> = { M: 'L', E: 'D', S: 'F' };
const rotationBase: Record<'x' | 'y' | 'z', Face> = { x: 'R', y: 'U', z: 'F' };
const isRotationFamily = (move: Move) => move.family === 'x' || move.family === 'y' || move.family === 'z';
const sameMove = (a: Move, b: Move) => a.family === b.family && a.amount === b.amount;
const auf = (amount: number): Move[] => amount === 0 ? [] : [{ family: 'U', amount: amount === 1 ? 1 : amount === 2 ? 2 : -1 }];

interface SavedAlg { caseId: string; alg: string }
interface CandidateTurn { move: Move; first: number; last: number; grip: number }

/** Apply a notation rotation to the current hold without treating it as a saved cube transition. */
function gripAfterRotation(grip: number, move: Move): number {
  const target = multiply(ROTATIONS[grip]!.state, moveState(move));
  return ROTATIONS.findIndex((rotation) => statesEqual(rotation.state, target));
}

function gripFromFacelets(facelets: string): number {
  const orientation = orientationOf(fromFacelets(facelets));
  return ROTATIONS.findIndex(({ state: rotated }) => {
    const candidate = orientationOf(rotated);
    return candidate.up === orientation.up && candidate.front === orientation.front;
  });
}

function gripAfterMove(grip: number, move: Move): number {
  if (FACES.includes(move.family as Face)) return grip;
  const orientedSolved = applyMoves(SOLVED_FACELETS, ROTATIONS[grip]!.moves);
  return gripFromFacelets(applyMoves(orientedSolved, [move]));
}

function knownLastLayerCandidates(
  canonical: CanonicalVideoPath,
  startGrip: number,
  ownAlgs: readonly SavedAlg[],
): Move[][] {
  const ll = canonical.lastLayer;
  if (!ll) return [];
  const ollMatch = /^OLL (\d+)$/.exec(ll.oll);
  const pllName = ll.pll === 'PLL skip' ? '' : ll.pll.replace(/-perm$/, '');
  const referenceOll = ollMatch ? OLL_ALGS[Number(ollMatch[1]) - 1] : undefined;
  const referencePll = pllName ? PLL_ALGS[pllName] : undefined;
  const ollOwn = ollMatch ? ownAlgs.find(({ caseId }) => caseId === `oll-${ollMatch[1]}`)?.alg : undefined;
  const pllOwn = pllName ? ownAlgs.find(({ caseId }) => caseId === `pll-${pllName}`)?.alg : undefined;
  if (ll.oll !== 'OLL skip' && !referenceOll && !ollOwn) return [];
  if (ll.pll !== 'PLL skip' && !referencePll && !pllOwn) return [];
  const olls = ll.oll === 'OLL skip' ? [''] : [...new Set([ollOwn, referenceOll].filter((x): x is string => Boolean(x)))];
  const plls = ll.pll === 'PLL skip' ? [''] : [...new Set([pllOwn, referencePll].filter((x): x is string => Boolean(x)))];
  if (!olls.length || !plls.length) return [];
  let setup: Move[];
  try { setup = rotationBetween(startGrip, ll.view); } catch { return []; }
  const candidates: Move[][] = [];
  const seen = new Set<string>();
  for (const ollAlg of olls) for (const pllAlg of plls) {
    let parsedOll: Move[], parsedPll: Move[];
    try { parsedOll = ollAlg ? parseAlg(ollAlg) : []; parsedPll = pllAlg ? parseAlg(pllAlg) : []; }
    catch { continue; }
    for (let pre = 0; pre < 4; pre++) for (let between = 0; between < 4; between++) for (let post = 0; post < 4; post++) {
      const moves = [...setup, ...auf(pre), ...parsedOll, ...auf(between), ...parsedPll, ...auf(post)];
      const key = moves.map((m) => `${m.family}${m.amount}`).join(' ');
      if (!seen.has(key)) { seen.add(key); candidates.push(moves); }
    }
  }
  return candidates;
}

function f2lSolvedOnD(facelets: string): boolean {
  for (let i = 27; i < 36; i++) if (facelets[i] !== facelets[31]) return false;
  for (const base of [9, 18, 36, 45]) for (let i = 3; i < 9; i++) if (facelets[base + i] !== facelets[base + 4]) return false;
  return true;
}

/** Recover only the case labels needed for notation matching from an exact legacy replay. */
export function legacyLastLayer(canonical: CanonicalVideoPath): NonNullable<CanonicalVideoPath['lastLayer']> | undefined {
  if (canonical.origin !== 'saved-legacy-notation' || canonical.states.length < canonical.moves.length + 1) return undefined;
  for (let from = 0; from < canonical.states.length; from++) for (const [view, rotation] of ROTATIONS.entries()) {
    let facelets: string;
    try { facelets = applyMoves(canonical.states[from]!, rotation.moves); } catch { continue; }
    if (!f2lSolvedOnD(facelets)) continue;
    try {
      const normalized = reframe(fromFacelets(facelets), { D: 'D' });
      if (!normalized) continue;
      const ollCase = classifyOll(normalized);
      if (ollCase === null) continue;
      let pllCase: string | null = null;
      if (ollCase === 0) pllCase = classifyPll(normalized);
      else {
        // The stock OLL table algorithm can leave a different permutation from the saved OLL.
        // Classify the actual oriented intermediate state reached by the saved transitions instead.
        let solvedAuf: string | null = null;
        for (let at = from + 1; at < canonical.states.length; at++) {
          const intermediate = applyMoves(canonical.states[at]!, rotation.moves);
          if (!f2lSolvedOnD(intermediate)) continue;
          const oriented = reframe(fromFacelets(intermediate), { D: 'D' });
          if (!oriented || classifyOll(oriented) !== 0) continue;
          const actualPll = classifyPll(oriented);
          if (!actualPll) continue;
          if (actualPll !== 'solved') { pllCase = actualPll; break; }
          solvedAuf ??= actualPll;
        }
        pllCase ??= solvedAuf;
      }
      if (pllCase === null) continue;
      const pll = pllCase === 'solved' ? 'PLL skip' : PLL_ALGS[pllCase] ? `${pllCase}-perm` : '';
      if (!pll) continue;
      return {
        from,
        view,
        oll: ollCase === 0 ? 'OLL skip' : `OLL ${ollCase}`,
        pll,
        shown: [],
        shownTimes: [],
      };
    } catch { continue; }
  }
  return undefined;
}

/** Match every standard algorithm turn to every saved state transition, not just its endpoint/case. */
function matchSavedLastLayer(
  candidate: readonly Move[], canonical: CanonicalVideoPath, from: number, initialGrip: number,
): CandidateTurn[] | undefined {
  const end = canonical.moves.length;
  if (from < 0 || from >= end || canonical.states.length < end + 1) return undefined;
  let cursor = from;
  let grip = initialGrip;
  const turns: CandidateTurn[] = [];
  const legacySteps = canonical.origin === 'saved-legacy-notation';
  for (let moveIndex = 0; moveIndex < candidate.length; moveIndex++) {
    const move = candidate[moveIndex]!;
    const fixedMove = relabelMoveAcrossGrips(move, grip, 0);
    if (isRotationFamily(move)) {
      const nextGrip = gripAfterRotation(grip, move);
      if (nextGrip < 0) return undefined;
      // Preserve an explicitly saved whole-cube rotation if it is present; inferred algorithm rotations
      // otherwise affect notation only and never consume or mutate a saved physical transition.
      const saved = canonical.moves[cursor]?.move;
      if (saved && isRotationFamily(saved) && sameMove(saved, fixedMove)
        && applyMoves(canonical.states[cursor]!, [fixedMove]) === canonical.states[cursor + 1]) cursor++;
      grip = nextGrip;
      continue;
    }
    let parts: Move[];
    try {
      parts = (algSteps([legacySteps ? move : fixedMove])[0] ?? [])
        .map((part) => legacySteps ? relabelMoveAcrossGrips(part, grip, 0) : part)
        .filter((part) => !isRotationFamily(part));
    } catch { return undefined; }
    if (!parts.length) return undefined;
    const first = cursor;
    if (cursor + parts.length > end) return undefined;
    for (let offset = 0; offset < parts.length; offset++) {
      const saved = canonical.moves[cursor + offset]?.move;
      if (!saved || isRotationFamily(saved)) return undefined;
    }
    // A slice or wide token can be split into several fixed-frame subturns in either
    // equivalent order. Match its complete saved-state interval, then pose-check every
    // underlying transition via CandidateTurn.first..last below.
    if (applyMoves(canonical.states[cursor]!, parts) !== canonical.states[cursor + parts.length]) return undefined;
    cursor += parts.length;
    turns.push({ move, first, last: cursor - 1, grip });
    // Wide and slice turns carry an implicit frame rotation in saved legacy notation.
    // Keep matching subsequent local moves in the same grip that legacy replay recovered.
    grip = gripAfterMove(grip, move);
  }
  return cursor === end ? turns : undefined;
}

function displayCandidate(
  candidate: readonly Move[], turns: readonly CandidateTurn[], canonical: CanonicalVideoPath,
  startMs: number, confidence: number,
): TimedMove[] {
  let physical = 0;
  return candidate.map((move) => {
    if (isRotationFamily(move)) {
      const next = turns[physical];
      const previous = turns[physical - 1];
      const nextInterval = next ? canonical.legacyIntervalsMs?.[next.first] : undefined;
      const previousInterval = previous ? canonical.legacyIntervalsMs?.[previous.last] : undefined;
      const t = next
        ? nextInterval?.startMs ?? Math.max(0, Math.round(canonical.moves[next.first]!.tMs - startMs - 80))
        : previousInterval?.endMs ?? Math.max(0, Math.round(canonical.moves[previous!.last]!.tMs - startMs));
      return { move, startMs: t, endMs: t, confidence };
    }
    const turn = turns[physical++]!;
    const startInterval = canonical.legacyIntervalsMs?.[turn.first];
    const endInterval = canonical.legacyIntervalsMs?.[turn.last];
    const absoluteEnd = canonical.moves[turn.last]!.tMs;
    const endMs = endInterval?.endMs ?? Math.max(0, Math.round(absoluteEnd - startMs));
    const moveStartMs = startInterval?.startMs ?? Math.max(0, endMs - 80);
    const moveConfidence = canonical.legacyConfidence?.[turn.last] ?? confidence;
    return { move, startMs: moveStartMs, endMs, confidence: moveConfidence };
  });
}

/** Express one move from a source grip in a different grip without changing its cube-state effect. */
export function relabelMoveAcrossGrips(move: Move, fromGrip: number, toGrip: number): Move {
  const family = move.family;
  if (family === 'M' || family === 'E' || family === 'S') {
    const fixed = faceAt(sliceBase[family as keyof typeof sliceBase], fromGrip);
    const targetFace = localFaceFor(fixed, toGrip);
    const targetFamily = axisFamily(targetFace, 'slice');
    return { family: targetFamily, amount: targetFace === sliceBase[targetFamily as keyof typeof sliceBase] ? move.amount : invertAmount(move.amount) };
  }
  if (family === 'x' || family === 'y' || family === 'z') {
    const fixed = faceAt(rotationBase[family as keyof typeof rotationBase], fromGrip);
    const targetFace = localFaceFor(fixed, toGrip);
    const targetFamily = axisFamily(targetFace, 'rotation');
    return { family: targetFamily, amount: targetFace === rotationBase[targetFamily as keyof typeof rotationBase] ? move.amount : invertAmount(move.amount) };
  }
  const isWide = family === family.toLowerCase();
  const sourceFace = (isWide ? family.toUpperCase() : family) as Face;
  const targetFace = localFaceFor(faceAt(sourceFace, fromGrip), toGrip);
  return { family: (isWide ? targetFace.toLowerCase() : targetFace) as MoveFamily, amount: move.amount };
}

/**
 * Recover only the transitions still present in a pre-canonical saved notation path.
 * Legacy frame rotations are removed by replaying their inverse against the exact centre map;
 * every retained turn must match the normalized replay state one transition at a time.
 * No video, model, or search code is involved. Historical same-face merges cannot be undone.
 */
export function legacyMovesToCanonicalPath(
  scramble: string,
  legacyMoves: readonly TimedMove[],
  startMs: number,
): { path: CanonicalVideoPath } | null {
  if (!Number.isFinite(startMs) || startMs < 0 || !legacyMoves.length) return null;
  try {
    const initial = scrambledFacelets(scramble);
    const initialOrientation = orientationOf(fromFacelets(initial));
    if (initialOrientation.up !== 'U' || initialOrientation.front !== 'F') return null;

    let replay = initial;
    let normalized = initial;
    let grip = 0;
    let startGrip = 0;
    let leading = true;
    let previousEndMs = -Infinity;
    const moves: DecodeOutput['moves'] = [];
    const legacyConfidence: number[] = [];
    const legacyIntervalsMs: { startMs: number; endMs: number }[] = [];
    const states = [initial];

    const normalizedReplay = (state: string, currentGrip: number) => {
      const rotation = ROTATIONS[currentGrip];
      if (!rotation) throw new Error('Unknown cube frame');
      return applyMoves(state, invertAlg(rotation.moves));
    };
    const gripFor = (state: string) => gripFromFacelets(state);

    for (const timed of legacyMoves) {
      const { move, endMs } = timed;
      if (!Number.isFinite(endMs) || endMs < previousEndMs || !Number.isFinite(timed.startMs) || timed.startMs > endMs || !Number.isFinite(startMs + endMs)) return null;
      if (!move || ![1, -1, 2].includes(move.amount) || !['U', 'R', 'F', 'D', 'L', 'B', 'u', 'r', 'f', 'd', 'l', 'b', 'M', 'E', 'S', 'x', 'y', 'z'].includes(move.family)) return null;
      previousEndMs = endMs;
      replay = applyMoves(replay, [move]);
      if (isRotation(move)) {
        if (endMs < 0 && !leading) return null;
        grip = gripFor(replay);
        if (grip < 0) return null;
        const nextNormalized = normalizedReplay(replay, grip);
        if (nextNormalized !== normalized) return null;
        if (leading) startGrip = grip;
      } else {
        if (endMs < 0 || timed.startMs < 0) return null;
        leading = false;
        const nextGrip = gripFor(replay);
        if (nextGrip < 0) return null;
        const nextNormalized = normalizedReplay(replay, nextGrip);
        const fixedMoves = (algSteps([move])[0] ?? []).map((part) => relabelMoveAcrossGrips(part, grip, 0));
        if (!fixedMoves.length) return null;
        let check = normalized;
        for (const fixedMove of fixedMoves) {
          check = applyMoves(check, [fixedMove]);
          moves.push({ move: fixedMove, tMs: startMs + endMs, rot: grip });
          legacyConfidence.push(Number.isFinite(timed.confidence) && timed.confidence >= 0 && timed.confidence <= 1 ? timed.confidence : 0.9);
          legacyIntervalsMs.push({ startMs: timed.startMs, endMs });
          states.push(check);
        }
        if (check !== nextNormalized) return null;
        normalized = nextNormalized;
        grip = nextGrip;
      }
    }
    if (!moves.length || !isSolved(replay) || !isSolved(normalized)) return null;
    return { path: { moves, states, solved: true, startGrip, origin: 'saved-legacy-notation', legacyConfidence, legacyIntervalsMs } };
  } catch {
    return null;
  }
}

const gripClose = (q: Orientation, grip: number) => {
  const g = gripPose(grip);
  const dot = Math.min(1, Math.abs(q[0] * g[0] + q[1] * g[1] + q[2] * g[2] + q[3] * g[3]));
  return 2 * Math.acos(dot) <= 20 * Math.PI / 180;
};
function referenceTop(canonical: CanonicalVideoPath, measuredStart?: Orientation, explicitStart?: Orientation): Face {
  if (canonical.referenceTop && FACES.includes(canonical.referenceTop)) return canonical.referenceTop;
  // A hand-set Cuber POV is the user's explicit U/F reference; use the saved grip before legacy cross fallback.
  if (explicitStart) return gripOf(explicitStart).top;
  if (measuredStart) return gripOf(measuredStart).top;
  if (Number.isInteger(canonical.startGrip) && canonical.startGrip >= 0 && canonical.startGrip < 24) {
    return gripOf(gripPose(canonical.startGrip)).top;
  }
  const output: DecodeOutput = {
    moves: canonical.moves,
    states: canonical.states,
    solved: canonical.solved,
    log: [],
    score: 0,
    ...(canonical.lastLayer ? { lastLayer: canonical.lastLayer } : {}),
  };
  const cross = crossFaceOf(output);
  if (cross && FACES.includes(cross as Face)) return OPPOSITE_FACE[cross as Face];
  if (Number.isInteger(canonical.startGrip) && canonical.startGrip >= 0 && canonical.startGrip < 24) {
    return gripOf(gripPose(canonical.startGrip)).top;
  }
  return measuredStart ? gripOf(measuredStart).top : gripOf(DEFAULT_START).top;
}
/** Strip continuous pitch/roll from notation grip; retain only yaw about the held U axis. */
function notationGripTrack(track: readonly PoseSample[], anchor: Orientation, startGrip: number): PoseSample[] {
  const anchorInverse = new Quaternion(...inverse(anchor));
  const base = gripPose(startGrip);
  return track.map(({ tMs, q }) => {
    const relative = anchorInverse.clone().multiply(new Quaternion(...q));
    const hemisphere = relative.w < 0 ? -1 : 1;
    const twist = new Quaternion(0, relative.y * hemisphere, 0, relative.w * hemisphere);
    if (twist.lengthSq() < 1e-12) return { tMs, q: base };
    twist.normalize();
    return { tMs, q: combine(base, twist.toArray() as Orientation) };
  });
}
/** Only a steady pose close to the same discrete hold may change notation; free tilt stays a view cue. */
function stableNotationGrip(track: readonly PoseSample[], tMs: number): number | undefined {
  const before = poseAt(track, Math.max(0, tMs - 50));
  const at = poseAt(track, tMs);
  if (!before || !at) return undefined;
  const grip = nearestGrip(at);
  if (nearestGrip(before) !== grip) return undefined;
  return gripClose(before, grip) && gripClose(at, grip) ? grip : undefined;
}
/** A local pose can veto notation without inventing a regrip time only when real samples settle around the turn. */
function settledLocalNotationGrip(track: readonly PoseSample[], tMs: number): number | undefined {
  const samples = track.filter(({ tMs: sampleMs }) => sampleMs >= tMs - 100 && sampleMs <= tMs + 100);
  if (samples.length < 2 || !samples.some(({ tMs: sampleMs }) => sampleMs < tMs)
    || !samples.some(({ tMs: sampleMs }) => sampleMs > tMs)) return undefined;
  const grip = nearestGrip(samples[0]!.q);
  let previous = samples[0]!;
  if (!gripClose(previous.q, grip)) return undefined;
  for (const sample of samples.slice(1)) {
    const dt = sample.tMs - previous.tMs;
    if (dt <= 0 || dt > 180 || !gripClose(sample.q, grip)) return undefined;
    previous = sample;
  }
  return grip;
}
/** A notation rotation needs a continuous, bounded transition between two settled discrete holds. */
function discreteRegripTime(track: readonly PoseSample[], lo: number, hi: number, from: number, to: number): number | undefined {
  const samples = track.filter(({ tMs }) => tMs >= lo - 100 && tMs <= hi + 160);
  const time = regripTime(track, lo, hi, gripPose(from), gripPose(to));
  if (time === undefined) return undefined;
  let sourceIndex = -1;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i]!;
    if (sample.tMs <= time && sample.tMs >= lo - 100 && gripClose(sample.q, from)) sourceIndex = i;
  }
  if (sourceIndex < 0) return undefined;
  const settled = samples.slice(sourceIndex + 1).filter((sample) => sample.tMs >= time && sample.tMs <= hi + 160 && gripClose(sample.q, to));
  if (settled.length < 2) return undefined;
  let previous = samples[sourceIndex]!;
  for (const sample of samples.slice(sourceIndex + 1).filter(({ tMs }) => tMs <= settled[1]!.tMs)) {
    const dt = sample.tMs - previous.tMs;
    if (dt <= 0 || dt > 180) return undefined;
    previous = sample;
  }
  return time;
}
/** Keep a quick, continuously observed cube regrip; slow x/z pose changes may be ordinary tilt. */
function quickDiscreteRegripTime(track: readonly PoseSample[], lo: number, hi: number, from: number, to: number): number | undefined {
  const time = discreteRegripTime(track, lo, hi, from, to);
  if (time === undefined) return undefined;
  const samples = track.filter(({ tMs }) => tMs >= lo - 100 && tMs <= hi + 160);
  const source = samples.filter(({ tMs, q }) => tMs <= time && gripClose(q, from)).at(-1);
  const target = samples.filter(({ tMs, q }) => tMs > time && gripClose(q, to));
  if (!source || target.length < 2 || target[1]!.tMs - source.tMs > 100) return undefined;
  return time;
}

/** Convert saved state transitions into solver notation without reading video or invoking search. */
export function relabelCanonicalPath(
  scramble: string,
  canonical: CanonicalVideoPath,
  cameraPoses: readonly PoseSample[],
  cuberPov?: Orientation,
  povTransform?: Orientation | null,
  confidence = 0.9,
  startMs = 0,
  ownAlgs: readonly SavedAlg[] = [],
): RelabeledCanonicalPath {
  const orderedPoses = [...cameraPoses].sort((a, b) => a.tMs - b.tMs);
  const uniquePoses = orderedPoses.filter((sample, index) => index === 0 || sample.tMs !== orderedPoses[index - 1]!.tMs);
  const track = solvePovTrack(uniquePoses, cuberPov, povTransform);
  const measuredStart = cuberPov ?? poseAt(track, 0);
  const top = referenceTop(canonical, measuredStart, cuberPov);
  const preferredGrip = Number.isInteger(canonical.startGrip) && canonical.startGrip >= 0 && canonical.startGrip < 24
    ? canonical.startGrip : nearestGrip(DEFAULT_START);
  const start = measuredStart ? nearestGripWithTop(measuredStart, top, preferredGrip)
    : nearestGripWithTop(gripPose(preferredGrip), top, preferredGrip);
  const anchor = measuredStart ?? gripPose(start);
  const gripTrack = notationGripTrack(track, anchor, start);

  let hold = start;
  // Keep the last pose-confirmed move as the regrip-search anchor across fallback spans.
  // Advancing this on every uncertain move can discard a real regrip observed earlier in the gap.
  let lastReliableMoveMs = startMs;
  let lastReliableMoveIndex = -1;
  const poseFallbackMoveIndices = new Set<number>();
  const moves: number[] = [];
  const resolveGapAfterRegrip = (regripMs: number, nextGrip: number, through: number) => {
    for (let gapIndex = lastReliableMoveIndex + 1; gapIndex < through; gapIndex++) {
      if (canonical.moves[gapIndex]!.tMs - startMs >= regripMs) {
        moves[gapIndex] = nextGrip;
        poseFallbackMoveIndices.delete(gapIndex);
      }
    }
  };
  canonical.moves.forEach(({ tMs }, index) => {
    const relativeMs = tMs - startMs;
    const measured = stableNotationGrip(gripTrack, relativeMs);
    const rawMeasured = stableNotationGrip(track, relativeMs);
    if (measured === undefined) poseFallbackMoveIndices.add(index);
    else if (measured !== hold) {
      const regripAt = discreteRegripTime(gripTrack, lastReliableMoveMs - startMs, relativeMs, hold, measured);
      if (regripAt !== undefined) {
        resolveGapAfterRegrip(regripAt, measured, index);
        hold = measured;
        lastReliableMoveMs = tMs;
        lastReliableMoveIndex = index;
      } else {
        const rawRegripAt = rawMeasured === undefined ? undefined
          : quickDiscreteRegripTime(track, lastReliableMoveMs - startMs, relativeMs, hold, rawMeasured);
        if (rawRegripAt !== undefined && rawMeasured !== undefined) {
          resolveGapAfterRegrip(rawRegripAt, rawMeasured, index);
          hold = rawMeasured;
          lastReliableMoveMs = tMs;
          lastReliableMoveIndex = index;
        } else poseFallbackMoveIndices.add(index);
      }
    } else if (rawMeasured !== undefined && rawMeasured !== hold) {
      const regripAt = quickDiscreteRegripTime(track, lastReliableMoveMs - startMs, relativeMs, hold, rawMeasured);
      if (regripAt !== undefined) {
        resolveGapAfterRegrip(regripAt, rawMeasured, index);
        hold = rawMeasured;
        lastReliableMoveMs = tMs;
        lastReliableMoveIndex = index;
      } else poseFallbackMoveIndices.add(index);
    } else {
      lastReliableMoveMs = tMs;
      lastReliableMoveIndex = index;
    }
    moves[index] = hold;
  });

  // Keep the fitted notation macro when the pose stays on one hold. If the measured hold changes inside
  // that macro, replay each saved fixed-frame transition instead; the macro's single `view` would erase it.
  const targetLastLayerGrip = canonical.lastLayer ? moves[canonical.lastLayer.from] ?? start : undefined;
  const gripChangesDuringLastLayer = canonical.lastLayer && targetLastLayerGrip !== undefined
    && moves.slice(canonical.lastLayer.from).some((grip) => grip !== targetLastLayerGrip);
  const lastLayer = canonical.lastLayer && targetLastLayerGrip !== undefined && !gripChangesDuringLastLayer
    ? { ...canonical.lastLayer, view: targetLastLayerGrip, shown: canonical.lastLayer.shown.map((move) => relabelMoveAcrossGrips(move, canonical.lastLayer!.view, targetLastLayerGrip)) }
    : undefined;
  const out: DecodeOutput = {
    moves: canonical.moves.map(({ move, tMs, rot }) => ({ move, tMs, rot })),
    states: canonical.states,
    solved: canonical.solved,
    ...(lastLayer ? { lastLayer } : {}),
    log: [],
    score: 0,
  };
  const timeline = cameraTimeline(out, startMs, { start, moves }, (lo, hi, from, to) => {
    const t = discreteRegripTime(track, lo - startMs, hi - startMs, from, to)
      ?? discreteRegripTime(gripTrack, lo - startMs, hi - startMs, from, to);
    return t === undefined ? undefined : startMs + t;
  }, false);
  let transitionIndex = 0;
  const timed: TimedMove[] = timeline.map(({ move, tMs, rotation }) => {
    const relativeMs = tMs - startMs;
    const index = rotation ? undefined : transitionIndex++;
    const interval = index === undefined ? undefined : canonical.legacyIntervalsMs?.[index];
    const moveConfidence = index === undefined ? confidence : canonical.legacyConfidence?.[index] ?? confidence;
    if (rotation) {
      const t = relativeMs < 0 ? -1 : Math.round(relativeMs);
      return { move, startMs: t, endMs: t, confidence: moveConfidence };
    }
    const endMs = interval?.endMs ?? Math.max(0, Math.round(relativeMs));
    const moveStartMs = interval?.startMs ?? Math.max(0, endMs - 80);
    return { move, startMs: moveStartMs, endMs, confidence: moveConfidence };
  });
  let replaySolved = false;
  try { replaySolved = isSolved(applyMoves(scrambledFacelets(scramble), timed.map(({ move }) => move))); }
  catch { replaySolved = false; }

  let notationMoves: TimedMove[] | undefined;
  let notationCandidateMatched = false;
  let notationInferred = false;
  const inferredLegacyLastLayer = canonical.lastLayer ? undefined : legacyLastLayer(canonical);
  const recognizedLastLayer = canonical.lastLayer ?? inferredLegacyLastLayer;
  const recognitionPath = recognizedLastLayer ? { ...canonical, lastLayer: recognizedLastLayer } : canonical;
  const llFrom = recognizedLastLayer?.from;
  const hasWeakLastLayerPose = llFrom !== undefined && poseFallbackMoveIndices.size > 0
    && [...poseFallbackMoveIndices].some((index) => index >= llFrom);
  if (llFrom !== undefined && llFrom < canonical.moves.length && hasWeakLastLayerPose) {
    const initialGrip = moves[llFrom] ?? start;
    const settledPoseEvidence = canonical.moves.map(({ tMs }) => settledLocalNotationGrip(track, tMs - startMs));
    const prefix: TimedMove[] = [];
    let physicalPrefix = 0;
    for (const item of timed) {
      // Preserve the saved start-grip rotation even when last-layer recognition begins at move zero.
      if (!isRotation(item.move) && physicalPrefix >= llFrom) break;
      prefix.push(item);
      if (!isRotation(item.move)) physicalPrefix++;
    }
    for (const candidate of knownLastLayerCandidates(recognitionPath, initialGrip, ownAlgs)) {
      const matched = matchSavedLastLayer(candidate, recognitionPath, llFrom, initialGrip);
      if (!matched) continue;
      // A settled calibrated hold is stronger than algorithm familiarity. Check every saved transition
      // covered by a notation turn, including the pieces of a decomposed wide or slice turn.
      const contradictsPose = matched.some((turn) => {
        for (let moveIndex = turn.first; moveIndex <= turn.last; moveIndex++) {
          const localPose = settledPoseEvidence[moveIndex];
          if (localPose !== undefined) {
            if (localPose !== turn.grip) return true;
            continue;
          }
          if (!poseFallbackMoveIndices.has(moveIndex) && moves[moveIndex] !== turn.grip) return true;
        }
        return false;
      });
      if (contradictsPose) continue;
      const display = displayCandidate(candidate, matched, recognitionPath, startMs, confidence);
      const proposed = [...prefix, ...display];
      const notationKey = (list: readonly TimedMove[]) => list.map(({ move }) => `${move.family}${move.amount}`).join(' ');
      if (notationKey(proposed) === notationKey(timed)) {
        notationCandidateMatched = true;
        break;
      }
      try {
        if (!isSolved(applyMoves(scrambledFacelets(scramble), proposed.map(({ move }) => move)))) continue;
      } catch { continue; }
      notationCandidateMatched = true;
      notationMoves = proposed;
      notationInferred = hasWeakLastLayerPose;
      break;
    }
  }

  return {
    moves: timed,
    ...(notationMoves ? { notationMoves } : {}),
    ...(notationCandidateMatched ? { notationCandidateMatched: true } : {}),
    ...(notationMoves ? { notationInferred } : {}),
    replaySolved,
    canonicalTimesMs: canonical.moves.map(({ tMs }) => tMs),
    poseFallbackMoveIndices: [...poseFallbackMoveIndices].sort((a, b) => a - b),
  };
}
