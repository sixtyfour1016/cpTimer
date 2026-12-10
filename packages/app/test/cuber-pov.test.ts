import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { applyMoves } from '@cube/engine';
import * as pov from '../src/cube3d/pov.js';
import { cameraPoseTrack } from '../src/camera/camera-pose-track.js';
import type { FrameObservation } from '@cube/contracts';

const solved = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const axis = (x: number, y: number, z: number, deg: number) => new Quaternion().setFromAxisAngle(new Vector3(x, y, z), deg * Math.PI / 180).toArray();
const close = (a: pov.Orientation, b: pov.Orientation) => expect(new Quaternion(...a).angleTo(new Quaternion(...b))).toBeLessThan(1e-6);

describe('Cuber POV', () => {
  it('keeps yellow up and blue toward the solver at the start', () => {
    expect(pov.gripOf(pov.DEFAULT_START)).toEqual({ top: 'D', front: 'B' });
  });
  it('carries the exact calibrated tilt and camera motion to the solver frame', () => {
    const start = axis(1, 0, 0, 31);
    const turn = axis(0, 1, 0, 62);
    const camera: pov.PoseSample[] = [{ tMs: 0, q: [0, 0, 0, 1] }, { tMs: 80, q: turn }];
    const track = pov.alignTrack(camera, start);
    close(track[0]!.q, start);
    close(pov.poseAt(track, 40)!, new Quaternion(...start).multiply(new Quaternion(...axis(0, 1, 0, 31))).toArray());
  });
  it('does not interpolate across occlusions or apply a recorded regrip twice', () => {
    const target = axis(0, 1, 0, 37);
    expect(pov.poseAt([{ tMs: 0, q: target }, { tMs: 500, q: target }], 250)).toBeUndefined();
    const facelets = applyMoves(solved, [{ family: 'y', amount: 1 }]);
    const rendered = new Quaternion(...pov.viewForPose(target, { facelets, turning: null }));
    close(rendered.multiply(new Quaternion(...pov.centrePose(facelets))).toArray(), target);
  });
  it('can drag through a pole and put white up from yellow up', () => {
    const yellowUp = axis(1, 0, 0, 180);
    expect(pov.gripOf(pov.dragPose(yellowUp, 0, 300)).top).toBe('U');
  });
  it('retimes a discrete regrip to the measured midpoint, not an earlier unrelated tilt', () => {
    const samples: pov.PoseSample[] = [0, 20, 20, 65, 90, 90].map((angle, i) => ({ tMs: i * 50, q: axis(0, 1, 0, angle) }));
    expect(pov.regripTime(samples, 0, 250, samples[0]!.q, samples.at(-1)!.q)).toBeCloseTo(128, 0);
  });
  it('keeps exact motion, nudges rough mode toward the case, and ignores tracking when off', () => {
    const measured = axis(1, 0, 0, 45), fixed = axis(1, 0, 0, 10), focus = axis(1, 0, 0, 65);
    close(pov.replayView('exact', measured, fixed, focus, 1), measured);
    close(pov.replayView('off', measured, fixed, focus, 1), fixed);
    close(pov.replayView('rough', measured, fixed, focus, 1), axis(1, 0, 0, 51));
    close(pov.replayView('exact', undefined, fixed, focus, 1), fixed);
  });
  it('rejects an isolated 90-degree fit jump, but keeps a progressive camera regrip', () => {
    const frame = (tMs: number, degrees: number) => ({
      tMs, frame: tMs, cubeFound: true, poseRvec: [degrees * Math.PI / 180, 0, 0],
      sides: ['up', 'right', 'front'].map((side, i) => ({ side, stickers: Array.from({ length: 9 }, () => ({ color: ['W', 'R', 'G'][i], confidence: 1 })) })),
    } as FrameObservation);
    const observation = [frame(0, 90), frame(33, 180), frame(66, 100), frame(99, 126), frame(132, 151), frame(165, 180)];
    const track = cameraPoseTrack(observation, { moves: [{ move: { family: 'R', amount: 1 }, tMs: 250, rot: 0 }], states: [solved], log: [], score: 0, solved: true }, 0, 200);
    expect(track.map((s) => s.tMs)).toEqual([0, 66, 99, 132, 165]);
    close(track.at(-1)!.q, axis(1, 0, 0, 90));
  });
});
