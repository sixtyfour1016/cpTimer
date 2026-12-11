import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Face } from '@cube/contracts';
import { applyMoves, ROTATIONS } from '@cube/engine';
import { FACE_NORMAL, FACE_ORDER, moveGeometry } from './geometry.js';
import type { View } from './focus.js';
import type { stateAt } from './state.js';

/** Right-handed render space, +X right, +Y up, +Z toward the viewer. Quaternion order xyzw. */
export type Orientation = [number, number, number, number];
export interface PoseSample { tMs: number; q: Orientation }
export type FollowMode = 'off' | 'exact' | 'rough';
const DEG = Math.PI / 180;
const MAX_GAP = 180;
const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const quat = (q: Orientation) => new Quaternion(...q);

export const combine = (a: Orientation, b: Orientation): Orientation => quat(a).multiply(quat(b)).toArray();
export const inverse = (q: Orientation): Orientation => quat(q).invert().toArray();
export const mix = (a: Orientation, b: Orientation, f: number): Orientation => quat(a).slerp(quat(b), f).toArray();
export const viewPose = (v: View): Orientation => new Quaternion().setFromEuler(new Euler(-v.pitch * DEG, v.yaw * DEG, 0)).toArray();

export function replayView(mode: FollowMode, measured: Orientation | undefined, fixed: Orientation, focus: Orientation | undefined, fade: number): Orientation {
  if (mode === 'off') return fixed;
  if (mode === 'exact' || !focus) return measured ?? fixed;
  const base = measured ?? fixed;
  const angle = quat(base).angleTo(quat(focus));
  const fraction = measured ? Math.min(0.3, 22 * DEG / Math.max(angle, 1e-9)) : 0.72;
  return mix(base, focus, fraction * fade);
}

/** Maps fixed centre colours to their current logical positions. */
export function centrePose(facelets: string): Orientation {
  const axis = (f: Face) => new Vector3(...FACE_NORMAL[FACE_ORDER.find((_, i) => facelets[i * 9 + 4] === f)!]);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(axis('R'), axis('U'), axis('F'))).toArray();
}

const GRIPS = ROTATIONS.map(({ moves }) => {
  const state = applyMoves(SOLVED, moves);
  return { q: centrePose(state), top: state[4]! as Face, front: state[22]! as Face };
});
export const gripPose = (index: number) => GRIPS[index]!.q;

export function nearestGrip(q: Orientation): number {
  const a = quat(q);
  let index = 0, best = -1;
  for (const [i, g] of GRIPS.entries()) {
    const score = Math.abs(a.dot(quat(g.q)));
    if (score > best) { index = i; best = score; }
  }
  return index;
}

/** Nearest discrete hold that preserves the known solver-up centre. */
export function nearestGripWithTop(q: Orientation, top: Face, preferred = -1): number {
  const a = quat(q);
  let index = -1, best = -1;
  for (const [i, g] of GRIPS.entries()) {
    if (g.top !== top) continue;
    const score = Math.abs(a.dot(quat(g.q)));
    if (score > best + 1e-12 || (Math.abs(score - best) <= 1e-12 && i === preferred)) {
      index = i;
      best = score;
    }
  }
  return index;
}

export function gripOf(q: Orientation) {
  const { top, front } = GRIPS[nearestGrip(q)]!;
  return { top, front };
}

export const DEFAULT_START = combine(viewPose({ yaw: 0, pitch: -25 }), GRIPS.find((g) => g.top === 'D' && g.front === 'B')!.q);

/** Screen-space drag rotates around either axis without Euler poles or a pitch stop. */
export function dragPose(q: Orientation, dx: number, dy: number): Orientation {
  const angle = Math.hypot(dx, dy);
  if (!angle) return q;
  const delta = new Quaternion().setFromAxisAngle(new Vector3(dy, dx, 0).normalize(), angle * 0.6 * DEG);
  return delta.multiply(quat(q)).normalize().toArray();
}

export function rollPose(q: Orientation, degrees: number): Orientation {
  return combine(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), degrees * DEG).toArray(), q);
}

export const CENTRE_COLOUR = { U: 'white', D: 'yellow', F: 'green', B: 'blue', R: 'red', L: 'orange' } as const;

export function poseAt(samples: readonly PoseSample[], tMs: number): Orientation | undefined {
  let lo = 0, hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (samples[mid]!.tMs < tMs) lo = mid + 1; else hi = mid;
  }
  const a = samples[lo - 1], b = samples[lo];
  if (b?.tMs === tMs) return b.q;
  if (!a || !b) return (a && tMs - a.tMs <= 70) ? a.q : (b && b.tMs - tMs <= 70) ? b.q : undefined;
  if (b.tMs - a.tMs > MAX_GAP) return undefined;
  return mix(a.q, b.q, (tMs - a.tMs) / (b.tMs - a.tMs));
}

export function alignTrack(camera: readonly PoseSample[], start: Orientation): PoseSample[] {
  const anchor = poseAt(camera, 0);
  if (!anchor) return [];
  const offset = combine(start, inverse(anchor));
  return [{ tMs: 0, q: start }, ...camera.filter((s) => s.tMs > 0).map(({ tMs, q }) => ({ tMs, q: combine(offset, q) }))];
}

/** Signed preference for the new hold. Pick the last crossing leading into it, not an early excursion. */
export function regripTime(samples: readonly PoseSample[], lo: number, hi: number, from: Orientation, to: Orientation): number | undefined {
  const a = quat(from), b = quat(to);
  const score = (q: Orientation) => Math.abs(b.dot(quat(q))) - Math.abs(a.dot(quat(q)));
  let previous: { tMs: number; score: number } | undefined;
  let time: number | undefined;
  for (const s of samples) {
    if (s.tMs < lo || s.tMs > hi) continue;
    const value = score(s.q);
    if (value < 0) time = undefined;
    if (previous && previous.score < 0 && value >= 0 && s.tMs - previous.tMs <= MAX_GAP) {
      time = previous.tMs + (s.tMs - previous.tMs) * (-previous.score / (value - previous.score));
    }
    previous = { tMs: s.tMs, score: value };
  }
  return time;
}

/** Undo the logical regrip before applying the absolute physical pose; never cancel a face turn. */
export function viewForPose(absolute: Orientation, state: ReturnType<typeof stateAt>): Orientation {
  let logical = centrePose(state.facelets);
  if (state.turning && ['x', 'y', 'z'].includes(state.turning.move.family)) {
    const { axis, angle } = moveGeometry(state.turning.move);
    const spin = new Quaternion().setFromAxisAngle(new Vector3().setComponent(axis, 1), angle * DEG * state.turning.progress);
    logical = spin.multiply(quat(logical)).toArray();
  }
  return combine(absolute, inverse(logical));
}
