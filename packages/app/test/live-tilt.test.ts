import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import type { FrameObservation } from '@cube/contracts';
import { applyMoves, parseAlg } from '@cube/engine';
import { cameraPoseTrack, liveCubePose, SOLVED_CUBE } from '../src/camera/camera-pose-track.js';
import { HOME_VIEW, smoothToward, tiltView } from '../src/cube3d/liveTilt.js';
import { nextLivePose } from '../src/camera/useScrambleCheck.js';
import { combine, viewForPose, viewPose, type Orientation } from '../src/cube3d/pov.js';
import { stateAt } from '../src/cube3d/state.js';
import { optionsFor } from '../src/layout/panel-options.js';

const COLOUR: Record<string, string> = { U: 'W', R: 'R', F: 'G', D: 'Y', L: 'O', B: 'B' };
const frame = (tMs: number, rvec: number[], state = SOLVED_CUBE, colours = true): FrameObservation =>
  ({
    frame: tMs, tMs, cubeFound: true, poseRvec: rvec,
    sides: (['up', 'right', 'front'] as const).map((side, f) => ({
      side,
      stickers: Array.from({ length: 9 }, (_, j) => ({ color: colours ? COLOUR[state[f * 9 + j]!] : null, confidence: 1 })),
    })),
  }) as unknown as FrameObservation;
const angle = (a: Orientation, b: Orientation) => new Quaternion(...a).angleTo(new Quaternion(...b));
const DEG = Math.PI / 180;

describe('the live cube pose', () => {
  const scrambled = applyMoves(SOLVED_CUBE, parseAlg("R U F2 L D'"));

  it('matches the hold by the scrambled colours, the same hold the replay track picks', () => {
    const o = frame(0, [Math.PI / 2, 0, 0], scrambled);
    const live = liveCubePose(o, scrambled)!;
    const track = cameraPoseTrack([o, frame(34, [Math.PI / 2, 0, 0], scrambled)], null, 0, Infinity, scrambled);
    expect(angle(live.q, track[0]!.q)).toBeLessThan(1e-6);
  });

  it('follows a tilt with no colours to check, carrying the hold on, for a short while only', () => {
    const first = liveCubePose(frame(0, [Math.PI / 2, 0, 0], scrambled), scrambled)!;
    const tilted = liveCubePose(frame(120, [Math.PI / 2 + 20 * DEG, 0, 0], scrambled, false), scrambled, first)!;
    expect(tilted.grip).toBe(first.grip);
    expect(angle(first.q, tilted.q)).toBeCloseTo(20 * DEG, 5);
    expect(liveCubePose(frame(5000, [Math.PI / 2, 0, 0], scrambled, false), scrambled, first)).toBeUndefined();
    expect(liveCubePose(frame(0, [Math.PI / 2, 0, 0], scrambled, false), scrambled)).toBeUndefined();
  });

  it('does not jump to another hold on continuity alone', () => {
    const first = liveCubePose(frame(0, [Math.PI / 2, 0, 0], scrambled), scrambled)!;
    // The pose network answers a quarter turn away (the cube looks the same without colours): the
    // preview must not turn at all, since the physical cube did not.
    const body = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    const quarter = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    const r = new Quaternion().multiplyQuaternions(body, quarter);
    const half = Math.acos(Math.min(1, r.w)) * 2;
    const s = Math.sin(half / 2) || 1;
    const rvec = [(r.x / s) * half, (r.y / s) * half, (r.z / s) * half];
    const flipped = liveCubePose(frame(120, rvec, scrambled, false), scrambled, first)!;
    expect(angle(flipped.q, first.q)).toBeLessThan(1e-6);
  });

  it('never steps back to an older reading: the late full observation only fixes the hold when nothing newer is shown', () => {
    const first = nextLivePose(undefined, frame(0, [Math.PI / 2, 0, 0], scrambled), scrambled)!;
    const early = nextLivePose(first, frame(240, [Math.PI / 2 + 10 * DEG, 0, 0], scrambled, false), scrambled)!;
    expect(angle(first.q, early.q)).toBeCloseTo(10 * DEG, 5);
    // The full observation for 120 ms arrives after the early pose for 240 ms: it is not shown.
    expect(nextLivePose(early, frame(120, [Math.PI / 2 + 5 * DEG, 0, 0], scrambled), scrambled)).toBe(early);
  });

  it('recovers the calibrated face mapping from centres after the stickers have been scrambled', () => {
    const first = liveCubePose(frame(0, [Math.PI / 2, 0, 0], scrambled), scrambled)!;
    const different = applyMoves(SOLVED_CUBE, parseAlg("R2 F D L2 B U'"));
    const recovered = liveCubePose(frame(5000, [Math.PI / 2 + 25 * DEG, 0, 0], different), scrambled, first);
    expect(recovered).toBeDefined();
    expect(angle(first.q, recovered!.q)).toBeCloseTo(25 * DEG, 5);
  });

  it('skips frames without a pose', () => {
    expect(liveCubePose({ ...frame(0, [0, 0, 0]), poseRvec: undefined } as unknown as FrameObservation, SOLVED_CUBE)).toBeUndefined();
  });
});

describe('the preview view', () => {
  const scramble = "R U F2 L D'";
  const q = viewPose({ yaw: 20, pitch: -30 });

  it('without calibration, the first pose shows as the usual view and later ones turn from there', () => {
    expect(angle(tiltView(q, scramble, null, q)!, HOME_VIEW)).toBeLessThan(1e-6);
    const turned = combine(viewPose({ yaw: 30, pitch: 0 }), q);
    expect(angle(tiltView(turned, scramble, null, q)!, HOME_VIEW)).toBeCloseTo(30 * DEG, 5);
  });

  it('with calibration, exactly as the cuber sees it', () => {
    const transform = viewPose({ yaw: 5, pitch: 10 });
    expect(angle(tiltView(q, scramble, transform, null)!, viewForPose(combine(transform, q), stateAt(scramble, [], 0)))).toBeLessThan(1e-6);
  });

  it('approaches the last measured orientation without overshooting during a detection gap', () => {
    const a = viewPose({ yaw: 0, pitch: 0 });
    const b = viewPose({ yaw: 10, pitch: 0 });
    let v = a;
    for (let t = 0; t < 3000; t += 16) {
      v = smoothToward(v, b, 16);
      expect(angle(a, v) + angle(v, b)).toBeCloseTo(angle(a, b), 5);
    }
    expect(angle(v, b)).toBeLessThan(0.5 * DEG);
    expect(smoothToward(v, b, 16)).toBe(v);
  });

  it('smooths: most of the way in a few hundred ms, never past the target', () => {
    const to = viewPose({ yaw: 60, pitch: 0 });
    let v = HOME_VIEW;
    for (let t = 0; t < 300; t += 16) v = smoothToward(v, to, 16);
    expect(angle(v, to)).toBeLessThan(angle(HOME_VIEW, to) * 0.1);
  });

  it('does not rotate for sub-degree pose noise once the preview has settled', () => {
    const a = viewPose({ yaw: 10, pitch: 0 });
    const noise = viewPose({ yaw: 10.4, pitch: 0 });
    expect(smoothToward(a, noise, 16)).toBe(a);
  });

  it('is an option of the preview panel, on by default, and old stored options get it', () => {
    expect(optionsFor('preview', {}).follow).toBe(true);
    expect(optionsFor('preview', { preview: { mode: '3D' } })).toEqual({ mode: '3D', follow: true });
    expect(optionsFor('preview', { preview: { mode: '3D', follow: false } }).follow).toBe(false);
  });
});
