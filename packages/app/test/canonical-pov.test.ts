import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, type Move } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, isSolved, moveState, OLL_ALGS, parseAlg, PLL_ALGS, ROTATIONS, solvedState, statesEqual } from '@cube/engine';
import { cameraMove } from '@cube/decoder';
import { moveText } from '../src/notation.js';
import type { SolveRow } from '../src/data/db.js';
import { endCardRows, prepareContent } from '../src/share/content.js';
import { stateAt } from '../src/cube3d/state.js';
import { gripPose, mix, nearestGrip, type PoseSample } from '../src/cube3d/pov.js';
import { legacyMovesToCanonicalPath, relabelCanonicalPath, relabelMoveAcrossGrips, type CanonicalVideoPath } from '../src/camera/canonical-pov.js';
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

  it('keeps a gradual PLL x-prime regrip and every saved E turn inside a fitted last layer', () => {
    const alg = parseAlg("U' R B' R' F R B R' F' R B R' F R B' R' F'");
    const body = alg.slice(1);
    const macro = parseAlg("x' R U' R' D R U R' D' R U R' D R U' R' D' x");
    expect(statesEqual(applyMoves(solvedState(), body), applyMoves(solvedState(), macro))).toBe(true);

    const xPrimeGrip = ROTATIONS.findIndex(({ moves }) => moves.length === 1 && moves[0]?.family === 'x' && moves[0]?.amount === -1);
    expect(xPrimeGrip).toBeGreaterThan(0);
    const scramble = formatAlg(invertAlg(alg));
    const times = [100, 200, 300, 400, 500, 600, 1100, ...Array.from({ length: alg.length - 7 }, (_, i) => 1200 + i * 100)];
    const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(alg))]);
    const path: CanonicalVideoPath = {
      moves: alg.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
      states,
      solved: true,
      startGrip: 0,
      lastLayer: { from: 1, view: 0, oll: 'OLL', pll: 'E', shown: body, shownTimes: times.slice(1) },
    };
    const poses: PoseSample[] = [0, 100, 200, 300, 400, 500, 600].map((tMs) => pose(tMs, 0));
    for (const [tMs, progress] of [[650, 1 / 8], [750, 3 / 8], [850, 5 / 8], [950, 7 / 8], [1000, 1]] as const) {
      poses.push({ tMs, q: mix(gripPose(0), gripPose(xPrimeGrip), progress) });
    }
    poses.push(...[1050, 1100, 1150].map((tMs) => pose(tMs, xPrimeGrip)));
    poses.push(...times.slice(7).map((tMs) => pose(tMs, xPrimeGrip)));

    const result = relabelCanonicalPath(scramble, path, poses, gripPose(0), null);
    const rotations = result.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family));
    expect(rotations.map(({ move }) => move)).toEqual([{ family: 'x', amount: -1 }]);
    expect(result.poseFallbackMoveIndices).toEqual([]);
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs)).toEqual(times);
    expect(result.replaySolved).toBe(true);

    let replay = applyMoves(SOLVED_FACELETS, invertAlg(alg));
    let turnIndex = 0;
    for (const { move } of result.moves) {
      replay = applyMoves(replay, [move]);
      if (['x', 'y', 'z'].includes(move.family)) continue;
      const expected = turnIndex < 6 ? states[turnIndex + 1]! : applyMoves(states[turnIndex + 1]!, ROTATIONS[xPrimeGrip]!.moves);
      expect(replay).toBe(expected);
      turnIndex++;
    }
    expect(turnIndex).toBe(alg.length);
  });

  it('prefers the standard E algorithm for the exact saved E transitions only while pose is weak', () => {
    const nonstandardBody = parseAlg("R B' R' F R B R' F' R B R' F R B' R' F'");
    expect(statesEqual(applyMoves(solvedState(), nonstandardBody), applyMoves(solvedState(), parseAlg(PLL_ALGS.E!)))).toBe(true);
    const alg = [{ family: 'U', amount: -1 } as const, ...nonstandardBody];
    const times = alg.map((_, i) => (i + 1) * 100);
    const scramble = formatAlg(invertAlg(alg));
    const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(alg))]);
    const path: CanonicalVideoPath = {
      moves: alg.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })), states, solved: true, startGrip: 0,
      lastLayer: { from: 1, view: 0, oll: 'OLL skip', pll: 'E-perm', shown: nonstandardBody, shownTimes: times.slice(1) },
    };

    const weak = relabelCanonicalPath(scramble, path, [], gripPose(0), null);
    expect(weak.notationInferred).toBe(true);
    expect(notation(weak.notationMoves!.filter(({ endMs }) => endMs >= 0))).toBe(`U' ${PLL_ALGS.E}`);
    expect(weak.moves.map(({ endMs }) => endMs)).toEqual(times);
    expect(weak.canonicalTimesMs).toEqual(times);
    expect(weak.replaySolved).toBe(true);

    const sparseNoisy: PoseSample[] = [pose(0, 0), { tMs: 850, q: mix(gripPose(0), gripPose(9), 0.5) }, pose(times.at(-1)!, 0)];
    const sparse = relabelCanonicalPath(scramble, path, sparseNoisy, gripPose(0), null);
    expect(sparse.notationInferred).toBe(true);
    expect(sparse.canonicalTimesMs).toEqual(times);

    const selected = relabelCanonicalPath(scramble, path, [], gripPose(0), null, 0.9, 0, [
      { caseId: 'pll-E', alg: formatAlg(nonstandardBody) },
    ]);
    expect(selected.notationInferred).not.toBe(true);
    expect(formatAlg(selected.moves.map(({ move }) => move))).toBe(`U' ${formatAlg(nonstandardBody)}`);

    const strongTrack = Array.from({ length: times.at(-1)! / 50 + 1 }, (_, i) => pose(i * 50, 0));
    const strong = relabelCanonicalPath(scramble, path, strongTrack, gripPose(0), null);
    expect(strong.notationInferred).not.toBe(true);
    expect(strong.moves.map(({ endMs }) => endMs)).toEqual(times);
  });

  it('derives E notation from legacy saved turns without pose and preserves strong measured grip evidence', () => {
    const body = parseAlg("R B' R' F R B R' F' R B R' F R B' R' F'");
    const alg = [{ family: 'U', amount: -1 } as const, ...body];
    const scramble = formatAlg(invertAlg(alg));
    const times = alg.map((_, i) => (i + 1) * 100);
    const legacy = alg.map((move, i) => ({ move, startMs: times[i]! - 70, endMs: times[i]!, confidence: 0.9 }));
    const canonicalPath = legacyMovesToCanonicalPath(scramble, legacy, 0)!.path;

    const withoutPose = relabelCanonicalPath(scramble, canonicalPath, [], undefined, null);
    expect(withoutPose.notationInferred).toBe(true);
    expect(formatAlg(withoutPose.notationMoves!.map(({ move }) => move))).toBe(`U' ${PLL_ALGS.E}`);
    expect(withoutPose.canonicalTimesMs).toEqual(canonicalPath.moves.map(({ tMs }) => tMs));

    const measured = Array.from({ length: times.at(-1)! / 50 + 1 }, (_, i) => pose(i * 50, 0));
    const withPose = relabelCanonicalPath(scramble, canonicalPath, measured, gripPose(0), null);
    expect(withPose.notationInferred).not.toBe(true);
    expect(withPose.moves.map(({ endMs }) => endMs)).toEqual(withoutPose.moves.map(({ endMs }) => endMs));
    expect(withPose.replaySolved).toBe(true);

    const solve: SolveRow = {
      id: 'legacy-e', sessionId: 'session', scramble, timeMs: 1800, penalty: 'OK', finishedAt: 1,
      reconstruction: { source: 'video', moves: withoutPose.moves }, notationMoves: withoutPose.notationMoves,
    };
    const prepared = prepareContent(solve);
    expect(prepared.moves.map(({ move }) => move)).toEqual(withoutPose.notationMoves!.map(({ move }) => move));
    const exported = endCardRows(prepared).flatMap((row) => row.moves).join(' ');
    expect(exported).toBe(withoutPose.notationMoves!.map(({ move }) => moveText(move, 'w')).join(' '));
    expect(isSolved(stateAt(scramble, solve.reconstruction!.moves, Infinity).facelets)).toBe(true);
  });

  it('leaves fixed-grip OLL and Aa PLL macros intact', () => {
    const cases = [
      { alg: `U' ${OLL_ALGS[17]} ${PLL_ALGS.Gd}`, oll: 'OLL 18', pll: 'Gd-perm' },
      { alg: PLL_ALGS.Aa!, oll: 'OLL skip', pll: 'Aa-perm' },
    ];
    for (const { alg: source, oll, pll } of cases) {
      const alg = parseAlg(source);
      const times = alg.map((_, i) => (i + 1) * 100);
      const scramble = formatAlg(invertAlg(alg));
      const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(alg))]);
      const path: CanonicalVideoPath = {
        moves: alg.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
        states,
        solved: true,
        startGrip: 0,
        lastLayer: { from: 0, view: 0, oll, pll, shown: alg, shownTimes: times },
      };
      const poses = Array.from({ length: (times.at(-1)! + 100) / 50 + 1 }, (_, i) => pose(i * 50, 0));
      const result = relabelCanonicalPath(scramble, path, poses, gripPose(0), null);

      expect(formatAlg(result.moves.map(({ move }) => move))).toBe(formatAlg(alg));
      expect(result.moves.map(({ endMs }) => endMs)).toEqual(times);
      expect(result.poseFallbackMoveIndices).toEqual([]);
      expect(result.replaySolved).toBe(true);
    }
  });

  it('recognizes known OLL turns by every saved transition without changing timing', () => {
    const alg = parseAlg(`${OLL_ALGS[0]} ${PLL_ALGS.T}`);
    const times = alg.map((_, i) => (i + 1) * 100);
    const scramble = formatAlg(invertAlg(alg));
    const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(alg))]);
    const path: CanonicalVideoPath = {
      moves: alg.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })), states, solved: true, startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL 1', pll: 'T-perm', shown: alg, shownTimes: times },
    };
    const before = structuredClone(path);
    const result = relabelCanonicalPath(scramble, path, [], gripPose(0), null);

    expect(result.notationInferred).not.toBe(true);
    expect(formatAlg(result.moves.map(({ move }) => move))).toBe(formatAlg(alg));
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.moves.map(({ endMs }) => endMs)).toEqual(times);
    expect(path).toEqual(before);
    expect(result.replaySolved).toBe(true);
  });

  it('leaves an unknown last-layer variant alone rather than relabeling it as a known case', () => {
    const alg = parseAlg("R U R' U' F R U R' U' F'");
    const times = alg.map((_, i) => (i + 1) * 100);
    const scramble = formatAlg(invertAlg(alg));
    const states = alg.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(alg))]);
    const path: CanonicalVideoPath = {
      moves: alg.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })), states, solved: true, startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL variant 999', pll: 'Mystery-perm', shown: alg, shownTimes: times },
    };
    const result = relabelCanonicalPath(scramble, path, [], gripPose(0), null);

    expect(result.notationInferred).not.toBe(true);
    expect(result.moves.map(({ endMs }) => endMs)).toEqual(times);
    expect(result.replaySolved).toBe(true);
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

  it('does not turn a one-frame grip excursion into a saved notation regrip', () => {
    const transientGrip = nearestGrip(gripPose(11));
    const poses = [0, 80, 120, 180, 210].map((tMs) => pose(tMs, 0))
      .concat([pose(260, transientGrip)], [280, 320, 410, 470].map((tMs) => pose(tMs, 0)));
    const result = relabelCanonicalPath(scramble, canonical, poses, gripPose(0), null);

    expect(result.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);
    expect(result.poseFallbackMoveIndices).toContain(1);
    expect(result.replaySolved).toBe(true);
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
