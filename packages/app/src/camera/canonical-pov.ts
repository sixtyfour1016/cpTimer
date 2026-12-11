import { FACES, type Face, type Move, type MoveFamily, type TimedMove } from '@cube/contracts';
import { applyMoves, isSolved } from '@cube/engine';
import { CAM, cameraTimeline, type DecodeOutput } from '@cube/decoder';
import { scrambledFacelets } from '@cube/timer';
import { DEFAULT_START, gripPose, nearestGrip, poseAt, regripTime, type Orientation, type PoseSample } from '../cube3d/pov.js';
import { solvePovTrack } from './camera-pose-track.js';

/** Immutable, fixed-frame transitions found by reconstruction; notation is derived separately. */
export interface CanonicalVideoPath {
  moves: DecodeOutput['moves'];
  states: string[];
  lastLayer?: DecodeOutput['lastLayer'];
  solved: boolean;
  /** The best known hold when the solve was originally reconstructed. */
  startGrip: number;
}

export interface RelabeledCanonicalPath {
  moves: TimedMove[];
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
const axisFamily = (face: Face, kind: 'slice' | 'rotation'): MoveFamily => {
  if (kind === 'slice') return face === 'U' || face === 'D' ? 'E' : face === 'R' || face === 'L' ? 'M' : 'S';
  return face === 'U' || face === 'D' ? 'y' : face === 'R' || face === 'L' ? 'x' : 'z';
};
const sliceBase: Record<'M' | 'E' | 'S', Face> = { M: 'L', E: 'D', S: 'F' };
const rotationBase: Record<'x' | 'y' | 'z', Face> = { x: 'R', y: 'U', z: 'F' };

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

const gripClose = (q: Orientation, grip: number) => {
  const g = gripPose(grip);
  const dot = Math.min(1, Math.abs(q[0] * g[0] + q[1] * g[1] + q[2] * g[2] + q[3] * g[3]));
  return 2 * Math.acos(dot) <= 20 * Math.PI / 180;
};
/** Only a steady pose close to the same discrete hold may change notation; free tilt stays a view cue. */
function stableNotationGrip(track: readonly PoseSample[], tMs: number): number | undefined {
  const before = poseAt(track, Math.max(0, tMs - 50));
  const at = poseAt(track, tMs);
  if (!before || !at) return undefined;
  const grip = nearestGrip(at);
  if (nearestGrip(before) !== grip) return undefined;
  return gripClose(before, grip) && gripClose(at, grip) ? grip : undefined;
}
/** A notation rotation needs an abrupt, persistent transition between two discrete holds. */
function discreteRegripTime(track: readonly PoseSample[], lo: number, hi: number, from: number, to: number): number | undefined {
  const samples = track.filter(({ tMs }) => tMs >= lo - 100 && tMs <= hi + 160);
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!, b = samples[i]!;
    const dt = b.tMs - a.tMs;
    if (a.tMs < lo || b.tMs > hi || dt <= 0 || dt > 120 || !gripClose(a.q, from)) continue;
    const dot = Math.min(1, Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3]));
    if (2 * Math.acos(dot) < 30 * Math.PI / 180) continue;
    const settled = samples.filter((s) => s.tMs >= b.tMs && s.tMs <= b.tMs + 160 && gripClose(s.q, to));
    if (settled.length < 2) continue;
    return regripTime(track, a.tMs, b.tMs, gripPose(from), gripPose(to)) ?? (a.tMs + b.tMs) / 2;
  }
  return undefined;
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
): RelabeledCanonicalPath {
  const track = solvePovTrack(cameraPoses, cuberPov, povTransform);
  const measuredStart = cuberPov ?? poseAt(track, 0);
  const start = measuredStart ? nearestGrip(measuredStart)
    : Number.isInteger(canonical.startGrip) && canonical.startGrip >= 0 && canonical.startGrip < 24
      ? canonical.startGrip : nearestGrip(DEFAULT_START);

  let hold = start;
  let previousMoveMs = startMs;
  const poseFallbackMoveIndices: number[] = [];
  const moves = canonical.moves.map(({ tMs }, index) => {
    const relativeMs = tMs - startMs;
    const measured = stableNotationGrip(track, relativeMs);
    if (measured === undefined) poseFallbackMoveIndices.push(index);
    else if (measured !== hold) {
      if (discreteRegripTime(track, previousMoveMs - startMs, relativeMs, hold, measured) === undefined) poseFallbackMoveIndices.push(index);
      else hold = measured;
    }
    previousMoveMs = tMs;
    return hold;
  });

  // Deliberately re-present the fixed-frame transitions, not the old POV's algorithm labels.
  // This also avoids turning a continuous pose change into a layer turn.
  const targetLastLayerGrip = canonical.lastLayer ? moves[canonical.lastLayer.from] ?? start : undefined;
  const lastLayer = canonical.lastLayer && targetLastLayerGrip !== undefined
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
    const t = discreteRegripTime(track, lo - startMs, hi - startMs, from, to);
    return t === undefined ? undefined : startMs + t;
  }, false);
  const timed: TimedMove[] = timeline.map(({ move, tMs, rotation }) => {
    const relativeMs = tMs - startMs;
    if (rotation) {
      const t = relativeMs < 0 ? -1 : Math.round(relativeMs);
      return { move, startMs: t, endMs: t, confidence };
    }
    const endMs = Math.max(0, Math.round(relativeMs));
    return { move, startMs: Math.max(0, endMs - 80), endMs, confidence };
  });
  let replaySolved = false;
  try { replaySolved = isSolved(applyMoves(scrambledFacelets(scramble), timed.map(({ move }) => move))); }
  catch { replaySolved = false; }

  return {
    moves: timed,
    replaySolved,
    canonicalTimesMs: canonical.moves.map(({ tMs }) => tMs),
    poseFallbackMoveIndices,
  };
}
