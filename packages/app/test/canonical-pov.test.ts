import { describe, expect, it } from 'vitest';
import type { Move } from '@cube/contracts';
import { applyMoves, invertAlg, isSolved, moveState, parseAlg, ROTATIONS, solvedState, statesEqual } from '@cube/engine';
import { cameraMove } from '@cube/decoder';
import { moveText } from '../src/notation.js';
import type { SolveRow } from '../src/data/db.js';
import { endCardRows, prepareContent } from '../src/share/content.js';
import { stateAt } from '../src/cube3d/state.js';
import { gripPose, mix, nearestGrip, type PoseSample } from '../src/cube3d/pov.js';
import { relabelCanonicalPath, relabelMoveAcrossGrips, type CanonicalVideoPath } from '../src/camera/canonical-pov.js';
import { replayMovesSolve } from '../src/camera/decode.worker.js';

const scramble = 'R U F2';
const canonicalMoves = parseAlg("F2 U' R'");
const canonical: CanonicalVideoPath = {
  moves: canonicalMoves.map((move, i) => ({ move, tMs: [120, 260, 410][i]!, rot: 0 })),
  states: canonicalMoves.reduce<string[]>((states, move) => [...states, applyMoves(states.at(-1)!, [move])], [applyMoves('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB', parseAlg(scramble))]),
  solved: true,
  startGrip: 0,
};

const pose = (tMs: number, grip: number): PoseSample => ({ tMs, q: gripPose(grip) });
const notation = (moves: readonly { move: Move; startMs: number; endMs: number }[]) =>
  moves.map(({ move }) => `${move.family}${move.amount === -1 ? "'" : move.amount === 2 ? '2' : ''}`).join(' ');

describe('canonical POV relabeling', () => {
  it('matches the existing fixed-face-to-grip transform under cube-state conjugation', () => {
    for (const [grip, rotation] of ROTATIONS.entries()) {
      const move = { family: 'R', amount: 1 } as const;
      const expected = cameraMove(move, grip);
      const candidates = [
        [...rotation.moves, move, ...invertAlg(rotation.moves)],
        [...invertAlg(rotation.moves), move, ...rotation.moves],
      ];
      expect(candidates.some((sequence) => statesEqual(applyMoves(solvedState(), sequence), moveState(expected)))).toBe(true);
    }
  });

  it('preserves outer, wide, slice and rotation effects across changed grips', () => {
    const families = ['U', 'D', 'R', 'L', 'F', 'B', 'u', 'd', 'r', 'l', 'f', 'b', 'M', 'E', 'S', 'x', 'y', 'z'] as const;
    for (const fromGrip of ROTATIONS.keys()) for (const toGrip of ROTATIONS.keys()) {
      for (const family of families) for (const amount of [1, -1, 2] as const) {
        const move = { family, amount };
        const relabeled = relabelMoveAcrossGrips(move, fromGrip, toGrip);
        const oldEffect = applyMoves(solvedState(), [...ROTATIONS[fromGrip]!.moves, move, ...invertAlg(ROTATIONS[fromGrip]!.moves)]);
        const newEffect = applyMoves(solvedState(), [...ROTATIONS[toGrip]!.moves, relabeled, ...invertAlg(ROTATIONS[toGrip]!.moves)]);
        expect(statesEqual(oldEffect, newEffect), `${family}${amount} ${fromGrip}→${toGrip} became ${relabeled.family}${relabeled.amount}`).toBe(true);
      }
    }
  });

  it('changes displayed face notation for a clearly different starting POV without changing canonical transitions or times', () => {
    const before = structuredClone(canonical);
    const front = relabelCanonicalPath(scramble, canonical, [], gripPose(0), null);
    const sideGrip = nearestGrip(gripPose(7));
    const side = relabelCanonicalPath(scramble, canonical, [], gripPose(sideGrip), null);

    expect(notation(front.moves.filter((m) => m.endMs >= 0))).toBe("F2 U' R'");
    expect(notation(side.moves.filter((m) => m.endMs >= 0))).toBe(notation(canonicalMoves.map((move) => ({ move: cameraMove(move, sideGrip), startMs: 0, endMs: 0 }))));
    expect(replayMovesSolve(scramble, front.moves.map((m) => m.move))).toBe(true);
    expect(replayMovesSolve(scramble, side.moves.map((m) => m.move))).toBe(true);
    expect(canonical).toEqual(before);
    expect(side.canonicalTimesMs).toEqual([120, 260, 410]);
    expect(side.poseFallbackMoveIndices).toEqual([0, 1, 2]);
  });

  it('uses a calibrated track to expose a discrete mid-solve regrip, never as a face transition', () => {
    const otherGrip = nearestGrip(gripPose(11));
    const poses = [0, 80, 150, 190, 250, 290].map((t) => pose(t, 0)).concat([330, 380, 430, 470].map((t) => pose(t, otherGrip)));
    const result = relabelCanonicalPath(scramble, canonical, poses, undefined, [0, 0, 0, 1]);

    expect(result.poseFallbackMoveIndices).toEqual([]);
    expect(result.moves.some((m) => m.move.family === 'x' || m.move.family === 'y' || m.move.family === 'z')).toBe(true);
    expect(result.moves.some((m) => m.endMs > 260 && m.endMs < 410 && ['x', 'y', 'z'].includes(m.move.family))).toBe(true);
    expect(result.canonicalTimesMs).toEqual([120, 260, 410]);
    expect(replayMovesSolve(scramble, result.moves.map((m) => m.move))).toBe(true);
  });

  it('marks moves without calibrated pose samples and keeps the prior grip instead of inferring tilt rotations', () => {
    const sparse: PoseSample[] = [pose(0, 0), pose(80, 0), pose(300, nearestGrip(gripPose(9)))];
    const result = relabelCanonicalPath(scramble, canonical, sparse, undefined, [0, 0, 0, 1]);

    expect(result.poseFallbackMoveIndices.length).toBeGreaterThan(0);
    expect(result.canonicalTimesMs).toEqual([120, 260, 410]);
    expect(replayMovesSolve(scramble, result.moves.map((m) => m.move))).toBe(true);
  });

  it('uses camera-to-cuber calibration in the stored transform direction and keeps solve-relative times', () => {
    const offset = 5000;
    const path: CanonicalVideoPath = { ...canonical, moves: canonical.moves.map((m) => ({ ...m, tMs: m.tMs + offset })) };
    const calibratedGrip = nearestGrip(gripPose(15));
    const samples = [0, 80, 120, 200, 260, 340, 410, 470].map((t) => pose(t, 0));
    const result = relabelCanonicalPath(scramble, path, samples, undefined, gripPose(calibratedGrip), 0.9, offset);

    expect(notation(result.moves.filter((m) => m.endMs >= 0))).toBe(notation(canonicalMoves.map((move) => ({ move: cameraMove(move, calibratedGrip), startMs: 0, endMs: 0 }))));
    expect(result.canonicalTimesMs).toEqual([5120, 5260, 5410]);
    expect(result.moves.filter((m) => m.move.family !== 'x' && m.move.family !== 'y' && m.move.family !== 'z').map((m) => m.endMs)).toEqual([120, 260, 410]);
    expect(result.poseFallbackMoveIndices).toEqual([]);
    expect(result.replaySolved).toBe(true);
  });

  it('does not emit notation rotations for continuous tilt', () => {
    const tilted = [0, 80, 150, 260, 340, 470].map((t) => ({ tMs: t, q: mix(gripPose(0), gripPose(2), t / 470) }));
    const result = relabelCanonicalPath(scramble, canonical, tilted, undefined, [0, 0, 0, 1]);
    expect(result.moves.filter((m) => ['x', 'y', 'z'].includes(m.move.family))).toEqual([]);
    expect(result.replaySolved).toBe(true);
  });

  it('keeps a wide last-layer move wide when its notation is relabeled', () => {
    const wide: CanonicalVideoPath = {
      moves: [{ move: { family: 'r', amount: -1 }, tMs: 120, rot: 0 }],
      states: [applyMoves('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB', parseAlg('r')), applyMoves('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB', parseAlg("r r'"))],
      solved: true,
      startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'test', pll: 'test', shown: [{ family: 'r', amount: -1 }], shownTimes: [120] },
    };
    const result = relabelCanonicalPath('r', wide, [], gripPose(7), null);
    expect(result.moves.some((m) => m.move.family === 'r' || m.move.family === 'l' || m.move.family === 'u' || m.move.family === 'd' || m.move.family === 'f' || m.move.family === 'b')).toBe(true);
    expect(replayMovesSolve('r', result.moves.map((m) => m.move))).toBe(true);
  });

  it('keeps every canonical transition and timestamp even when adjacent turns simplify away', () => {
    const moves = parseAlg("R' U' U");
    const start = applyMoves('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB', parseAlg('R'));
    const repeated: CanonicalVideoPath = {
      moves: moves.map((move, i) => ({ move, tMs: [100, 200, 300][i]!, rot: 0 })),
      states: moves.reduce<string[]>((states, move) => [...states, applyMoves(states.at(-1)!, [move])], [start]),
      solved: true,
      startGrip: 0,
    };
    const result = relabelCanonicalPath('R', repeated, [], gripPose(0), null);

    expect(result.moves.map(({ move }) => move)).toEqual(moves);
    expect(result.moves.map(({ endMs }) => endMs)).toEqual([100, 200, 300]);
    expect(result.canonicalTimesMs).toEqual([100, 200, 300]);
    expect(replayMovesSolve('R', result.moves.map(({ move }) => move))).toBe(true);
  });

  it('feeds the persisted POV moves to the same replay and export-content consumers', () => {
    const result = relabelCanonicalPath(scramble, canonical, [], gripPose(7), null);
    const solve: SolveRow = {
      id: 'pov-export', sessionId: 'session', scramble, timeMs: 500, penalty: 'OK', finishedAt: 1,
      reconstruction: { source: 'video', moves: result.moves },
    };
    const prepared = prepareContent(solve);
    const exported = endCardRows(prepared).flatMap((row) => row.moves);

    const replayMoves = [...prepared.inspection, ...prepared.moves];

    expect(replayMoves).toEqual(result.moves);
    expect(exported).toEqual(result.moves.map(({ move }) => moveText(move, 'w')));
    expect(replayMovesSolve(scramble, replayMoves.map(({ move }) => move))).toBe(true);
    expect(isSolved(stateAt(scramble, replayMoves, Infinity).facelets)).toBe(true);
  });
});
