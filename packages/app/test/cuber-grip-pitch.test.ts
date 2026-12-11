import { expect, it } from 'vitest';
import type { Move } from '@cube/contracts';
import { cameraMove, startGripFor } from '@cube/decoder';
import { applyMoves, formatAlg, invertAlg, parseAlg, ROTATIONS } from '@cube/engine';
import { Quaternion, Vector3 } from 'three';
import { gripOf, gripPose, mix, poseAt, type PoseSample } from '../src/cube3d/pov.js';
import { relabelCanonicalPath, type CanonicalVideoPath } from '../src/camera/canonical-pov.js';
import { solvePovTrack } from '../src/camera/camera-pose-track.js';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const pairAlg = parseAlg("U R U' R'");
const scramble = formatAlg(invertAlg(pairAlg));
const initial = applyMoves(SOLVED, parseAlg(scramble));
const path: CanonicalVideoPath = {
  moves: pairAlg.map((move, i) => ({ move, tMs: (i + 1) * 200, rot: 0 })),
  states: pairAlg.reduce<string[]>((states, move) => [...states, applyMoves(states.at(-1)!, [move])], [initial]),
  solved: true,
  startGrip: 0,
  referenceTop: 'D',
};
const moveNotation = (moves: readonly { move: Move }[]) => formatAlg(moves.map(({ move }) => move));
const tilted = (grip: number, degrees: number): PoseSample['q'] => {
  const radians = degrees * Math.PI / 180;
  const pitch = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), radians);
  return new Quaternion(...gripPose(grip)).multiply(pitch).toArray() as PoseSample['q'];
};
const gripFor = (top: string, front?: string) => ROTATIONS.findIndex((_, i) => {
  const hold = gripOf(gripPose(i));
  return hold.top === top && (front === undefined || hold.front === front);
});

it('derives yellow-up from the known white cross and keeps the explicit front reference', () => {
  const solved = { moves: [], states: [SOLVED], solved: true, log: [], score: 0 };
  const grip = startGripFor(solved, 'U', 'F');
  expect(gripOf(gripPose(grip))).toEqual({ top: 'D', front: 'F' });
});

it('does not turn a held F2L trajectory into x regrips when continuous pitch makes yellow face the viewer', () => {
  const yellowUp = gripFor('D', 'F');
  expect(yellowUp).toBeGreaterThanOrEqual(0);
  expect(gripOf(gripPose(yellowUp)).front).toBe('F');
  const expectedHeld = pairAlg.map((move) => cameraMove(move, yellowUp));
  const pitchOnly: PoseSample[] = [
    { tMs: 0, q: tilted(yellowUp, 8) },
    { tMs: 100, q: tilted(yellowUp, 45) },
    { tMs: 150, q: tilted(yellowUp, 88) },
    { tMs: 200, q: tilted(yellowUp, 88) },
    { tMs: 300, q: tilted(yellowUp, 88) },
    { tMs: 400, q: tilted(yellowUp, 88) },
    { tMs: 500, q: tilted(yellowUp, 45) },
    { tMs: 600, q: tilted(yellowUp, 8) },
    { tMs: 700, q: tilted(yellowUp, 8) },
    { tMs: 800, q: tilted(yellowUp, 8) },
  ];
  const pitched = relabelCanonicalPath(scramble, path, pitchOnly, gripPose(yellowUp), null);
  expect(pitched.replaySolved).toBe(true);
  expect(pitched.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
  expect(pitched.moves.filter(({ move, endMs }) => endMs >= 0 && ['x', 'y', 'z'].includes(move.family))).toEqual([]);
  expect(moveNotation(pitched.moves.filter(({ move, endMs }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family))))
    .toBe(formatAlg(expectedHeld));
  expect(pitched.moves.filter(({ move, endMs }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs))
    .toEqual(path.moves.map(({ tMs }) => tMs));
  const differentPOV = gripFor('D', 'R');
  const viewedFromDifferentPOV = relabelCanonicalPath(scramble, path, pitchOnly, gripPose(differentPOV), null);
  expect(moveNotation(viewedFromDifferentPOV.moves.filter(({ move, endMs }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family))))
    .toBe(formatAlg(pairAlg.map((move) => cameraMove(move, differentPOV))));
  expect(viewedFromDifferentPOV.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
  expect(viewedFromDifferentPOV.replaySolved).toBe(true);

  const calibratedOnly = relabelCanonicalPath(scramble, path, pitchOnly, undefined, [0, 0, 0, 1]);
  expect(calibratedOnly.moves.filter(({ move, endMs }) => endMs >= 0 && ['x', 'y', 'z'].includes(move.family))).toEqual([]);
  expect(moveNotation(calibratedOnly.moves.filter(({ move, endMs }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family))))
    .toBe(formatAlg(expectedHeld));
  expect(calibratedOnly.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
  expect(calibratedOnly.replaySolved).toBe(true);
});

it('keeps a corroborated yaw crossing through an ambiguous turn between pose samples', () => {
  const yellowUp = gripFor('D', 'F');
  const regripped = gripFor('D', 'R');
  expect(gripOf(gripPose(yellowUp))).toEqual({ top: 'D', front: 'F' });
  expect(gripOf(gripPose(regripped)).top).toBe('D');
  const alg = parseAlg("U R U' R'");
  const times = [150, 220, 285, 350];
  const scramble = formatAlg(invertAlg(alg));
  const initialState = applyMoves(SOLVED, parseAlg(scramble));
  const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initialState]);
  const path: CanonicalVideoPath = {
    moves: alg.map((move, index) => ({ move, tMs: times[index]!, rot: 0 })),
    states,
    solved: true,
    startGrip: 0,
    referenceTop: 'D',
  };
  const yaw = (fraction: number) => mix(gripPose(yellowUp), gripPose(regripped), fraction);
  const hold = (tMs: number, grip: number): PoseSample => ({ tMs, q: gripPose(grip) });
  const poses: PoseSample[] = [
    ...[0, 80, 100].map((tMs) => hold(tMs, yellowUp)),
    { tMs: 120, q: yaw(1 / 3) },
    { tMs: 140, q: yaw(2 / 3) },
    ...[160, 180, 200, 220, 260, 285, 350].map((tMs) => hold(tMs, regripped)),
  ];

  const replayTrack = solvePovTrack(poses, gripPose(yellowUp), null);
  const replayPoseAtFirstTurn = poseAt(replayTrack, 150);
  expect(replayPoseAtFirstTurn).toBeDefined();
  expect(gripOf(replayPoseAtFirstTurn!).front).toBe(gripOf(gripPose(regripped)).front);

  const result = relabelCanonicalPath(scramble, path, poses, gripPose(yellowUp), null);
  const physical = result.moves.filter(({ endMs, move }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family));
  expect(physical.map(({ move }) => move)).toEqual(alg.map((move) => cameraMove(move, regripped)));
  expect(result.poseFallbackMoveIndices).toEqual([]);
  expect(result.canonicalTimesMs).toEqual(times);
  expect(physical.map(({ endMs }) => endMs)).toEqual(times);
  expect(result.replaySolved).toBe(true);
});

it('uses solve-wide evidence to recover a settled y regrip after a long pose gap', () => {
  const yellowUp = gripFor('D', 'F');
  const changedFrontGrip = gripFor('D', 'R');
  const alg = Array.from({ length: 15 }, () => pairAlg).flat();
  const longScramble = formatAlg(invertAlg(alg));
  const initialState = applyMoves(SOLVED, parseAlg(longScramble));
  const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initialState]);
  const longPath: CanonicalVideoPath = {
    moves: alg.map((move, index) => ({ move, tMs: (index + 1) * 100, rot: 0 })),
    states,
    solved: true,
    startGrip: 0,
    referenceTop: 'D',
  };
  const pitch = (grip: number) => tilted(grip, 88);
  const start = new Quaternion(...pitch(yellowUp));
  const end = start.clone()
    .multiply(new Quaternion(...gripPose(yellowUp)).invert())
    .multiply(new Quaternion(...gripPose(changedFrontGrip)))
    .toArray() as PoseSample['q'];
  const poses: PoseSample[] = [
    ...[0, 50, 100, 150, 200].map((tMs) => ({ tMs, q: pitch(yellowUp) })),
    ...[[250, .2], [300, .4], [350, .6], [400, .8], [450, 1]]
      .map(([tMs, progress]) => ({ tMs: tMs!, q: mix(start.toArray() as PoseSample['q'], end, progress!) })),
    ...Array.from({ length: 20 }, (_, i) => 5100 + i * 50).map((tMs) => ({ tMs, q: end })),
  ];

  const result = relabelCanonicalPath(longScramble, longPath, poses, gripPose(yellowUp), null);
  const activeMoves = result.moves.filter(({ endMs, move }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family));
  expect(activeMoves.slice(0, 3).map(({ move }) => move)).toEqual(
    alg.slice(0, 3).map((move) => cameraMove(move, yellowUp)),
  );
  expect(activeMoves.slice(3).map(({ move }) => move)).toEqual(
    alg.slice(3).map((move) => cameraMove(move, changedFrontGrip)),
  );
  expect(result.poseFallbackMoveIndices).toEqual([2]);
  expect(result.canonicalTimesMs).toEqual(longPath.moves.map(({ tMs }) => tMs));
  expect(activeMoves.map(({ endMs }) => endMs)).toEqual(longPath.moves.map(({ tMs }) => tMs));
  expect(result.replaySolved).toBe(true);
});

it('keeps a long unobserved grip change unresolved instead of guessing the missing regrip', () => {
  const yellowUp = gripFor('D', 'F');
  const changedFrontGrip = gripFor('D', 'R');
  const alg = Array.from({ length: 15 }, () => pairAlg).flat();
  const longScramble = formatAlg(invertAlg(alg));
  const initialState = applyMoves(SOLVED, parseAlg(longScramble));
  const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initialState]);
  const longPath: CanonicalVideoPath = {
    moves: alg.map((move, index) => ({ move, tMs: (index + 1) * 100, rot: 0 })),
    states,
    solved: true,
    startGrip: 0,
    referenceTop: 'D',
  };
  const poses: PoseSample[] = [
    ...[0, 50, 100].map((tMs) => ({ tMs, q: gripPose(yellowUp) })),
    ...Array.from({ length: 20 }, (_, i) => 5100 + i * 50).map((tMs) => ({ tMs, q: gripPose(changedFrontGrip) })),
  ];

  const result = relabelCanonicalPath(longScramble, longPath, poses, gripPose(yellowUp), null);
  expect(result.poseFallbackMoveIndices.length).toBeGreaterThan(47);
  expect(result.moves.filter(({ endMs, move }) => endMs >= 0 && ['x', 'y', 'z'].includes(move.family))).toEqual([]);
  expect(result.moves.filter(({ endMs, move }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family))
    .map(({ move }) => move)).toEqual(alg.map((move) => cameraMove(move, yellowUp)));
  expect(result.canonicalTimesMs).toEqual(longPath.moves.map(({ tMs }) => tMs));
  expect(result.moves.filter(({ endMs }) => endMs >= 0).map(({ endMs }) => endMs))
    .toEqual(longPath.moves.map(({ tMs }) => tMs));
  expect(result.replaySolved).toBe(true);
});

it('follows a settled y regrip while keeping yellow up and changing the front face', () => {
  const yellowUp = gripFor('D', 'F');
  const unchangedFront = gripOf(gripPose(yellowUp)).front;
  const changedFrontGrip = gripFor('D', 'R');
  expect(changedFrontGrip).toBeGreaterThanOrEqual(0);
  expect(gripOf(gripPose(changedFrontGrip)).front).not.toBe(unchangedFront);
  const realY: PoseSample[] = [
    ...[0, 100, 200].map((tMs) => ({ tMs, q: gripPose(yellowUp) })),
    { tMs: 250, q: mix(gripPose(yellowUp), gripPose(changedFrontGrip), .25) },
    { tMs: 275, q: mix(gripPose(yellowUp), gripPose(changedFrontGrip), .5) },
    { tMs: 300, q: gripPose(changedFrontGrip) },
    ...[350, 400, 500, 600, 700, 800].map((tMs) => ({ tMs, q: gripPose(changedFrontGrip) })),
  ];
  const regripped = relabelCanonicalPath(scramble, path, realY, gripPose(yellowUp), null);
  expect(regripped.moves.filter(({ move, endMs }) => endMs >= 0 && ['x', 'y', 'z'].includes(move.family)).map(({ move }) => move.family))
    .toContain('y');
  expect(regripped.moves.filter(({ endMs, move }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family)).map(({ move }) => move))
    .toEqual([cameraMove(pairAlg[0]!, yellowUp), ...pairAlg.slice(1).map((move) => cameraMove(move, changedFrontGrip))]);

  const relativeY = new Quaternion(...gripPose(yellowUp)).invert()
    .multiply(new Quaternion(...gripPose(changedFrontGrip)));
  const pitchedStart = new Quaternion(...tilted(yellowUp, 88));
  const pitchedEnd = pitchedStart.clone().multiply(relativeY).toArray() as PoseSample['q'];
  const tiltedY: PoseSample[] = [
    { tMs: 0, q: tilted(yellowUp, 8) },
    { tMs: 100, q: tilted(yellowUp, 45) },
    ...[150, 200, 300, 400].map((tMs) => ({ tMs, q: tilted(yellowUp, 88) })),
    ...[[430, .25], [460, .5], [490, .75]].map(([tMs, f]) => ({ tMs: tMs!, q: mix(pitchedStart.toArray() as PoseSample['q'], pitchedEnd, f!) })),
    ...[520, 560, 600, 700, 800].map((tMs) => ({ tMs, q: pitchedEnd })),
  ];
  const tiltedRegrip = relabelCanonicalPath(scramble, path, tiltedY, gripPose(yellowUp), null);
  expect(tiltedRegrip.moves.filter(({ move, endMs }) => endMs >= 0 && ['x', 'y', 'z'].includes(move.family)).map(({ move }) => move.family))
    .toContain('y');
  expect(tiltedRegrip.moves.filter(({ move, endMs }) => endMs >= 0 && !['x', 'y', 'z'].includes(move.family)).map(({ move }) => move))
    .toEqual([cameraMove(pairAlg[0]!, yellowUp), cameraMove(pairAlg[1]!, yellowUp),
      ...pairAlg.slice(2).map((move) => cameraMove(move, changedFrontGrip))]);
  expect(tiltedRegrip.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
  expect(tiltedRegrip.replaySolved).toBe(true);
});
