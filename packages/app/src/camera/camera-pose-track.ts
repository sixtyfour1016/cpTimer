import { Quaternion, Vector3 } from 'three';
import type { FrameObservation } from '@cube/contracts';
import { CAM, type DecodeOutput } from '@cube/decoder';
import { alignTrack, combine, gripPose, inverse, mix, nearestGrip, poseAt, type Orientation, type PoseSample } from '../cube3d/pov.js';

const SIDES = ['up', 'right', 'front', 'down', 'left', 'back'];
const FACE: Record<string, string> = { W: 'U', R: 'R', G: 'F', Y: 'D', O: 'L', B: 'B' };
const aroundX = (angle: number) => new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle).toArray();
const FROM_CV = aroundX(Math.PI); // OpenCV right/down/away → viewer right/up/toward.
const TO_BODY = aroundX(Math.PI / 2); // R/U/F → fitter geometry +X/+Z/−Y.
const DEG = Math.PI / 180;
export const SOLVED_CUBE = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

export function cameraPoseTrack(observations: readonly FrameObservation[], out: DecodeOutput | null, startMs: number, stopMs: number, referenceState = SOLVED_CUBE): PoseSample[] {
  if (out && !out.moves.length) return [];
  const samples: PoseSample[] = [];
  let k = 0;
  for (const o of [...observations].sort((a, b) => a.tMs - b.tMs)) {
    if (o.tMs < startMs - 180 || o.tMs > stopMs) continue;
    const r = (o as FrameObservation & { poseRvec?: number[] }).poseRvec;
    if (!r || r.length !== 3 || !r.every(Number.isFinite)) continue;
    while (out?.moves[k] && out.moves[k]!.tMs <= o.tMs) k++;
    const state = out ? out.states[k] : referenceState;
    if (!state) continue;
    const v = new Vector3(r[0], r[1], r[2]);
    const q = new Quaternion().setFromAxisAngle(v.clone().normalize(), v.length()).toArray();
    const body = combine(combine(FROM_CV, q), TO_BODY);
    const previous = samples.at(-1);
    const preferred = out?.moves[Math.min(k, out.moves.length - 1)]?.rot;
    const items = o.sides.flatMap((s) => {
      const side = SIDES.indexOf(s.side);
      return side < 0 ? [] : s.stickers.flatMap((st, i) => st.color && st.confidence >= 0.55
        ? [{ j: side * 9 + i, c: FACE[st.color], w: st.confidence * (i === 4 ? 3 : 1) }] : []);
    });
    if (items.length < 3) continue;
    // A single face cannot disambiguate a quarter-turn about its normal.
    if (!out && (items.length < 8 || items.filter(({ j }) => j % 9 === 4).length < 2)) continue;
    const tMs = o.tMs - startMs;
    const dt = previous ? tMs - previous.tMs : Infinity;
    if (dt <= 0) continue;
    const prevQ = previous && dt <= 180 ? new Quaternion(...previous.q) : undefined;
    const minContinuity = Math.cos(Math.min(110, Math.max(36, 8 + dt * 0.85)) * DEG / 2);
    let best = -Infinity, result: Orientation | undefined;
    for (const [i, perm] of CAM.entries()) {
      const fixed = combine(body, gripPose(i));
      const score = items.reduce((sum, { j, c, w }) => sum + (state[perm[j]!] === c ? w : -w), 0);
      if (score <= 0 || (!out && items.some(({j, c}) => state[perm[j]!] !== c))) continue;
      const continuity = prevQ ? Math.abs(new Quaternion(...fixed).dot(prevQ)) : 1;
      // A symmetry snap isn't a physical regrip. If the readings don't support any
      // plausible continuation, leave a gap instead of rotating the overlay 90° in one frame.
      if (continuity < minContinuity) continue;
      const rank = score + 8 * (continuity - 1) + (i === preferred ? 0.5 : 0);
      if (rank > best) { best = rank; result = fixed; }
    }
    if (result) samples.push({ tMs, q: result });
  }
  return samples;
}

export function calibrationReference(observations: readonly FrameObservation[], referenceState = SOLVED_CUBE): Orientation | undefined {
  const samples = cameraPoseTrack(observations, null, 0, Infinity, referenceState);
  if (samples.length < 5 || samples.at(-1)!.tMs - samples[0]!.tMs < 180) return undefined;
  const first = new Quaternion(...samples[0]!.q);
  if (samples.some(({q}) => first.angleTo(new Quaternion(...q)) > 9 * DEG)) return undefined;
  return samples.reduce((q, s, i) => mix(q, s.q, 1 / (i + 1)), samples[0]!.q);
}

export const cameraToCuber = (camera: Orientation, cuber: Orientation): Orientation => combine(cuber, inverse(camera));
export const projectCuberTrack = (samples: readonly PoseSample[], transform: Orientation): PoseSample[] =>
  samples.map(({tMs, q}) => ({tMs, q: combine(transform, q)}));

/** A hand-set starting pose overrides the saved calibration for this solve only. */
export function solvePovTrack(samples: readonly PoseSample[], manual?: Orientation, transform?: Orientation | null): PoseSample[] {
  return manual ? alignTrack(samples, manual) : transform ? projectCuberTrack(samples, transform) : [];
}

/** Treat a pose in the middle of a regrip as ambiguous, not as a third hold. */
export function stablePoseGrip(track: readonly PoseSample[], tMs: number): number | undefined {
  const a = poseAt(track, Math.max(0, tMs - 42)), b = poseAt(track, tMs);
  if (!a || !b) return undefined;
  const i = nearestGrip(a);
  return i === nearestGrip(b) && new Quaternion(...b).angleTo(new Quaternion(...gripPose(i))) < Math.PI / 4 ? i : undefined;
}

/** The live pose of the cube in the camera, with which of the 24 holds it was matched to. */
export interface LivePose { tMs: number; q: Orientation; grip: number }

/** How long a pose may carry the hold on by continuity alone (no colours to check it against). */
const LIVE_CARRY_MS = 1500;

/**
 * One frame's cube pose, for following the cube live (the scramble preview tilting with your hands).
 *
 * The pose network's rotation is ambiguous up to the cube's 24 symmetries, so each hold is tried:
 * one whose visible stickers all match the scrambled state wins (nearest the last pose on a tie).
 * Mid-scramble, or with the cube half hidden, the colours cannot match, so the hold nearest the
 * last pose carries on: the tilt still follows, for up to 1.5 s without a colour check.
 */
export function liveCubePose(o: FrameObservation, referenceState: string, previous?: LivePose): LivePose | undefined {
  const r = (o as FrameObservation & { poseRvec?: number[] }).poseRvec;
  if (!r || r.length !== 3 || !r.every(Number.isFinite)) return undefined;
  const v = new Vector3(r[0], r[1], r[2]);
  const len = v.length();
  const q = len > 1e-9 ? new Quaternion().setFromAxisAngle(v.clone().divideScalar(len), len).toArray() : ([0, 0, 0, 1] as Orientation);
  const body = combine(combine(FROM_CV, q), TO_BODY);
  const items = o.sides.flatMap((s) => {
    const side = SIDES.indexOf(s.side);
    return side < 0 ? [] : s.stickers.flatMap((st, i) => (st.color && st.confidence >= 0.55 ? [{ j: side * 9 + i, c: FACE[st.color] }] : []));
  });
  const carry = previous && o.tMs - previous.tMs <= LIVE_CARRY_MS && o.tMs > previous.tMs ? previous : undefined;
  const centers = items.filter(({j}) => j % 9 === 4);
  const hasCenters = new Set(centers.map(({c}) => c)).size >= 2;
  const near = (fixed: Orientation) => (carry ? Math.abs(new Quaternion(...fixed).dot(new Quaternion(...carry.q))) : 0);
  let best: LivePose | undefined;
  let bestRank = -Infinity;
  for (const [i, perm] of CAM.entries()) {
    const fixed = combine(body, gripPose(i));
    const matches = items.length >= 4 && items.every(({ j, c }) => referenceState[perm[j]!] === c);
    // Centres keep their colour even when the real cube no longer matches the reference scramble.
    const matchesCenters = hasCenters && centers.every(({ j, c }) => SOLVED_CUBE[perm[j]!] === c);
    if (!matches && !matchesCenters && !carry) continue;
    const rank = (matches ? 11 : matchesCenters ? 10 : 0) + near(fixed);
    if (rank > bestRank) { bestRank = rank; best = { tMs: o.tMs, q: fixed, grip: i }; }
  }
  // Continuity alone must look like a real movement, not a jump to another hold.
  if (best && bestRank < 10 && near(best.q) < Math.cos((60 * DEG) / 2)) return undefined;
  return best;
}
