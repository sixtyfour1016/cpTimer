import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, type Move } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, isSolved, moveState, OLL_ALGS, parseAlg, PLL_ALGS, ROTATIONS, solvedState, statesEqual } from '@cube/engine';
import { cameraMove, algSteps } from '@cube/decoder';
import { moveText } from '../src/notation.js';
import type { SolveRow } from '../src/data/db.js';
import { endCardRows, prepareContent } from '../src/share/content.js';
import { stateAt } from '../src/cube3d/state.js';
import { gripPose, mix, nearestGrip, type PoseSample } from '../src/cube3d/pov.js';
import { legacyMovesToCanonicalPath, legacyLastLayer, relabelCanonicalPath, relabelMoveAcrossGrips, type CanonicalVideoPath } from '../src/camera/canonical-pov.js';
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
    expect(strong.notationMoves).toBeUndefined();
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

  it('keeps the initial explicit POV setup when matching standard E notation on a weak-pose legacy solve', () => {
    const body = parseAlg("R B' R' F R B R' F' R B R' F R B' R' F'");
    const alg = [{ family: 'U', amount: -1 } as const, ...body];
    const scramble = formatAlg(invertAlg(alg));
    const legacy = alg.map((move, i) => ({ move, startMs: i * 100, endMs: (i + 1) * 100, confidence: 0.9 }));
    const canonicalPath = legacyMovesToCanonicalPath(scramble, legacy, 0)!.path;

    const result = relabelCanonicalPath(scramble, canonicalPath, [], gripPose(6), null);
    expect(result.notationInferred).toBe(true);
    expect(result.notationMoves).toBeDefined();
    expect(result.notationMoves![0]!.move.family).toBe('x');
    expect(result.notationMoves![0]!.move.amount).toBe(2);
    expect(result.canonicalTimesMs).toEqual(canonicalPath.moves.map(({ tMs }) => tMs));
    expect(result.moves.map(({ endMs }) => endMs).filter((t) => t >= 0)).toEqual(legacy.map(({ endMs }) => endMs));
    expect(result.replaySolved).toBe(true);
  });

  it('preserves a strong contradictory tilt on the exact saved E path instead of forcing standard notation', () => {
    const body = parseAlg("R B' R' F R B R' F' R B R' F R B' R' F'");
    const alg = [{ family: 'U', amount: -1 } as const, ...body];
    const scramble = formatAlg(invertAlg(alg));
    const legacy = alg.map((move, i) => ({ move, startMs: i * 100, endMs: (i + 1) * 100, confidence: 0.9 }));
    const canonicalPath = legacyMovesToCanonicalPath(scramble, legacy, 0)!.path;
    const poses = Array.from({ length: 36 }, (_, i) => pose(i * 50, 6));

    const result = relabelCanonicalPath(scramble, canonicalPath, poses, gripPose(6), null);

    expect(result.notationMoves).toBeUndefined();
    expect(result.notationInferred).not.toBe(true);
    expect(result.canonicalTimesMs).toEqual(canonicalPath.moves.map(({ tMs }) => tMs));
    expect(result.replaySolved).toBe(true);
  });

  it('lets settled local tilt after an occlusion veto familiar notation without timing a regrip', () => {
    const x2Grip = ROTATIONS.findIndex(({ state }) => statesEqual(state, moveState({ family: 'x', amount: 2 })));
    const reference = parseAlg(PLL_ALGS.T!);
    const setup = ROTATIONS[x2Grip]!.moves;
    const local = reference.map((move) => relabelMoveAcrossGrips(move, 0, x2Grip));
    const full = [...setup, ...local, ...invertAlg(setup)];
    const scramble = formatAlg(invertAlg(full));
    let t = 0;
    const saved = full.map((move, i) => {
      const leading = i < setup.length;
      const endMs = leading ? -1 : (t += 100);
      return { move, startMs: leading ? -1 : endMs - 60, endMs, confidence: 0.9 };
    });
    const path = legacyMovesToCanonicalPath(scramble, saved, 0)!.path;
    const savedTimes = path.moves.map(({ tMs }) => tMs);
    const lastLayer = legacyLastLayer(path)!;
    expect(lastLayer.pll).toBe('T-perm');

    const weak = relabelCanonicalPath(scramble, path, [], undefined, null);
    expect(weak.notationCandidateMatched).toBe(true);
    expect(weak.notationInferred).toBe(true);

    const settledA = lastLayer.view;
    const settledB = nearestGrip(gripPose((settledA + 6) % 24));
    expect(settledB).not.toBe(settledA);
    const bTime = savedTimes[Math.floor(savedTimes.length / 2)]!;
    const poses = [0, 50, 100, 150, 200].map((tMs) => pose(tMs, settledA))
      .concat([-100, -50, 0, 50, 100].map((offset) => pose(bTime + offset, settledB)));
    const original = structuredClone(path);
    const result = relabelCanonicalPath(scramble, path, poses, gripPose(settledA), null);

    expect(result.notationCandidateMatched).not.toBe(true);
    expect(result.notationMoves).toBeUndefined();
    expect(result.notationInferred).not.toBe(true);
    expect(result.poseFallbackMoveIndices).toContain(savedTimes.indexOf(bTime));
    expect(result.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);
    expect(result.moves.map(({ move }) => move)).toEqual(path.moves.map(({ move }) => relabelMoveAcrossGrips(move, 0, settledA)));
    const frame = ROTATIONS[settledA]!.moves;
    let replayState = applyMoves(path.states[0]!, frame);
    for (let index = 0; index < result.moves.length; index++) {
      replayState = applyMoves(replayState, [result.moves[index]!.move]);
      expect(replayState).toBe(applyMoves(path.states[index + 1]!, frame));
    }
    expect(result.canonicalTimesMs).toEqual(savedTimes);
    expect(result.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs))
      .toEqual(savedTimes);
    expect(result.replaySolved).toBe(true);
    expect(path).toEqual(original);

    const agreeingPoses = [0, 50, 100, 150, 200].map((tMs) => pose(tMs, settledA))
      .concat([-100, -50, 0, 50, 100].map((offset) => pose(bTime + offset, settledA)));
    const agreeing = relabelCanonicalPath(scramble, path, agreeingPoses, gripPose(settledA), null);
    expect(agreeing.notationCandidateMatched).toBe(true);
    expect(agreeing.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);

    const oneSample = [0, 50, 100, 150, 200].map((tMs) => pose(tMs, settledA))
      .concat([pose(bTime, settledB)]);
    const sparse = relabelCanonicalPath(scramble, path, oneSample, gripPose(settledA), null);
    expect(sparse.notationCandidateMatched).toBe(true);
    expect(sparse.poseFallbackMoveIndices).toContain(savedTimes.indexOf(bTime));
    expect(sparse.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);
  });

  it('uses local settled evidence to veto a decomposed slice candidate across an occlusion', () => {
    const steps = algSteps(parseAlg(PLL_ALGS.H!));
    const expanded = steps.flat();
    const scramble = formatAlg(invertAlg(expanded));
    const times = expanded.map((_, i) => (i + 1) * 100);
    const states = expanded.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(expanded))]);
    const path: CanonicalVideoPath = {
      moves: expanded.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
      states,
      solved: true,
      startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL skip', pll: 'H-perm', shown: expanded, shownTimes: times },
    };
    const weak = relabelCanonicalPath(scramble, path, [], undefined, null);
    expect(weak.notationCandidateMatched).toBe(true);
    expect(weak.notationInferred).toBe(true);

    const targetStep = steps.reduce((last, step, index) => step.length > 1 ? index : last, -1);
    const firstSubturn = steps.slice(0, targetStep).reduce((count, step) => count + step.length, 0);
    expect(targetStep).toBeGreaterThan(0);
    const targetTime = times[firstSubturn]!;
    const settledB = 1;
    const poses = [0, 50, 100, 150, 200].map((tMs) => pose(tMs, 0))
      .concat([-100, -50, 0, 50, 100].map((offset) => pose(targetTime + offset, settledB)));
    const result = relabelCanonicalPath(scramble, path, poses, gripPose(0), null);

    expect(result.poseFallbackMoveIndices).toContain(firstSubturn);
    expect(result.notationCandidateMatched).not.toBe(true);
    expect(result.notationMoves).toBeUndefined();
    expect(result.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.moves.map(({ endMs }) => endMs).filter((t) => t >= 0)).toEqual(times);
    expect(result.replaySolved).toBe(true);
  });

  it('checks a wide-turn candidate against settled local pose samples after an occlusion', () => {
    const algorithm = parseAlg(OLL_ALGS[1]!);
    const steps = algSteps(algorithm);
    const expanded = steps.flat();
    const scramble = formatAlg(invertAlg(expanded));
    const times = expanded.map((_, i) => (i + 1) * 100);
    const states = expanded.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, invertAlg(expanded))]);
    const path: CanonicalVideoPath = {
      moves: expanded.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
      states,
      solved: true,
      startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL 2', pll: 'PLL skip', shown: expanded, shownTimes: times },
    };
    const weak = relabelCanonicalPath(scramble, path, [], undefined, null);
    expect(weak.notationCandidateMatched).toBe(true);
    expect(weak.notationInferred).toBe(true);

    const targetStep = algorithm.reduce((last, move, index) => move.family === move.family.toLowerCase() ? index : last, -1);
    const firstSubturn = steps.slice(0, targetStep).reduce((count, step) => count + step.length, 0);
    expect(targetStep).toBeGreaterThan(0);
    expect(algorithm[targetStep]!.family).toMatch(/^[a-z]$/);
    const targetTime = times[firstSubturn]!;
    const settledB = 1;
    const poses = [0, 50, 100, 150, 200].map((tMs) => pose(tMs, 0))
      .concat([-100, -50, 0, 50, 100].map((offset) => pose(targetTime + offset, settledB)));
    const result = relabelCanonicalPath(scramble, path, poses, gripPose(0), null);

    expect(result.poseFallbackMoveIndices).toContain(firstSubturn);
    expect(result.notationCandidateMatched).not.toBe(true);
    expect(result.notationMoves).toBeUndefined();
    expect(result.moves.filter(({ move }) => ['x', 'y', 'z'].includes(move.family))).toEqual([]);
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.moves.map(({ endMs }) => endMs)).toEqual(times);
    expect(result.replaySolved).toBe(true);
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

  it('recovers Aa and Ab from weak-pose legacy notation at several saved start grips', () => {
    const cases = [
      { name: 'Aa', alg: PLL_ALGS.Aa! },
      { name: 'Ab', alg: PLL_ALGS.Ab! },
    ];
    const grips = [0, nearestGrip(gripPose(6)), nearestGrip(gripPose(12))];
    for (const { name, alg: source } of cases) {
      const reference = parseAlg(source);
      const scramble = formatAlg(invertAlg(reference));
      for (const grip of grips) {
        const setup = ROTATIONS[grip]!.moves;
        const local = reference.map((move) => relabelMoveAcrossGrips(move, 0, grip));
        const full = [...setup, ...local, ...invertAlg(setup)];
        expect(replayMovesSolve(scramble, full), `${name} fixture at grip ${grip}`).toBe(true);
        const times = full.map((_, i) => (i + 1) * 100);
        const saved = full.map((move, i) => ({ move, startMs: move.family === 'x' || move.family === 'y' || move.family === 'z' ? times[i]! : times[i]! - 65, endMs: times[i]!, confidence: 0.81 }));
        const path = legacyMovesToCanonicalPath(scramble, saved, 0)!.path;
        const original = structuredClone(path);
        expect(legacyLastLayer(path)?.pll, `${name} label at grip ${grip}`).toBe(`${name}-perm`);
        const result = relabelCanonicalPath(scramble, path, [], undefined, null);
        expect(result.notationInferred, `${name} at grip ${grip}`).toBe(true);
        expect(result.notationMoves, `${name} at grip ${grip}`).toBeDefined();
        expect(formatAlg(result.notationMoves!.map(({ move }) => move).filter(({ family }) => !['x', 'y', 'z'].includes(family)))
          ).toBe(formatAlg(reference.filter(({ family }) => !['x', 'y', 'z'].includes(family))));
        expect(replayMovesSolve(scramble, result.notationMoves!.map(({ move }) => move))).toBe(true);
        expect(result.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
        expect(result.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs)).toEqual(path.moves.map(({ tMs }) => Math.max(0, tMs)));
        expect(result.replaySolved).toBe(true);
        expect(path).toEqual(original);

        const strongTrack = Array.from({ length: times.at(-1)! / 50 + 1 }, (_, i) => pose(i * 50, grip));
        const strong = relabelCanonicalPath(scramble, path, strongTrack, gripPose(grip), null);
        expect(strong.notationInferred).not.toBe(true);
        expect(strong.notationMoves).toBeUndefined();
        expect(strong.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
        expect(strong.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs)).toEqual(path.moves.map(({ tMs }) => Math.max(0, tMs)));
        expect(strong.replaySolved).toBe(true);
      }
    }
  });

  it('recovers Aa and Ab from legacy saved notation with no camera tilt', () => {
    const cases = [
      { name: 'Aa', alg: PLL_ALGS.Aa! },
      { name: 'Ab', alg: PLL_ALGS.Ab! },
    ];
    for (const { name, alg: source } of cases) {
      const solution = parseAlg(source);
      const scramble = formatAlg(invertAlg(solution));
      const times = solution.map((_, i) => (i + 1) * 100);
      const saved = solution.map((move, i) => ({ move, startMs: times[i]! - 60, endMs: times[i]!, confidence: 0.9 }));
      const path = legacyMovesToCanonicalPath(scramble, saved, 0)!.path;
      const original = structuredClone(path);
      const result = relabelCanonicalPath(scramble, path, [], undefined, null);
      expect(result.notationInferred, name).toBe(true);
      expect(result.notationMoves, name).toBeDefined();
      expect(replayMovesSolve(scramble, result.notationMoves!.map(({ move }) => move))).toBe(true);
      expect(result.replaySolved).toBe(true);
      expect(result.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
      expect(path).toEqual(original);
    }
  });

  it('matches saved wide-turn OLL and PLL transitions after their implicit grip changes', () => {
    const alg = parseAlg(`U ${OLL_ALGS[1]} U2 ${PLL_ALGS.Aa} U'`);
    const scramble = formatAlg(invertAlg(alg));
    const times = alg.map((_, i) => (i + 1) * 100);
    const saved = alg.map((move, i) => ({ move, startMs: times[i]! - 60, endMs: times[i]!, confidence: 0.9 }));
    const path = legacyMovesToCanonicalPath(scramble, saved, 0)!.path;
    const original = structuredClone(path);

    const result = relabelCanonicalPath(scramble, path, [], undefined, null);

    expect(result.notationCandidateMatched).toBe(true);
    expect(result.notationInferred).toBe(true);
    expect(result.notationMoves).toBeDefined();
    expect(replayMovesSolve(scramble, result.notationMoves!.map(({ move }) => move))).toBe(true);
    expect(result.replaySolved).toBe(true);
    expect(result.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
    expect(path).toEqual(original);

    const canonicalPath: CanonicalVideoPath = {
      moves: path.moves, states: path.states, solved: path.solved, startGrip: 0,
      lastLayer: { from: 1, view: 0, oll: 'OLL 2', pll: 'Aa-perm', shown: alg.slice(1), shownTimes: times.slice(1) },
    };
    const canonicalResult = relabelCanonicalPath(scramble, canonicalPath, [], undefined, null);
    expect(canonicalResult.notationCandidateMatched).toBe(true);
    expect(canonicalResult.notationInferred).not.toBe(true);
    expect(canonicalResult.notationMoves).toBeUndefined();
    expect(canonicalResult.replaySolved).toBe(true);
    expect(canonicalResult.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
  });

  it('measures weak-pose legacy coverage for every stock PLL and every OLL-plus-PLL pair', () => {
    const pllNames = Object.keys(PLL_ALGS);
    const pllCoverage = new Set<string>();
    const ollCoverage = new Set<number>();
    const pairCoverage = new Set<string>();
    const rewrittenPll = new Set<string>();
    const rewrittenOll = new Set<number>();
    const rewrittenPairs = new Set<string>();
    const labelCoverage = new Set<string>();
    const labelMisses: string[] = [];
    const strongMisses: string[] = [];
    const misses: string[] = [];
    const noFallback: string[] = [];
    const x2Grip = ROTATIONS.findIndex(({ state }) => statesEqual(state, moveState({ family: 'x', amount: 2 })));
    expect(x2Grip).toBeGreaterThanOrEqual(0);
    const grip = x2Grip;
    const auf = (amount: number): Move[] => amount === 0 ? [] : [{ family: 'U', amount: amount === 1 ? 1 : amount === 2 ? 2 : -1 }];
    const check = (label: string, solution: Move[]) => {
      // V-perm's conventional macro ends in a y rotation; restore the original whole-cube frame
      // so this legacy save begins from the normal U-up/F-front scramble frame.
      const fixed = label.endsWith(' + V') || label === 'PLL V' ? [...solution, ...parseAlg("y'")] : solution;
      const scramble = formatAlg(invertAlg(fixed));
      const setup = ROTATIONS[grip]!.moves;
      const local = fixed.map((move) => relabelMoveAcrossGrips(move, 0, grip));
      const full = [...setup, ...local, ...invertAlg(setup)];
      if (!replayMovesSolve(scramble, full)) { misses.push(`${label}: transformed fixture unsolved`); return; }
      let t = 0;
      const saved = full.map((move, i) => {
        const leadingRotation = i < setup.length;
        const endMs = leadingRotation ? -1 : (t += 100);
        return { move, startMs: leadingRotation ? -1 : endMs - 60, endMs, confidence: 0.9 };
      });
      const converted = legacyMovesToCanonicalPath(scramble, saved, 0);
      if (!converted) { misses.push(`${label}: legacy conversion rejected`); return; }
      const originalPath = structuredClone(converted.path);
      const detected = legacyLastLayer(converted.path);
      const expectedOll = label.startsWith('PLL ') ? 'OLL skip' : `OLL ${label.split(' ')[1]}`;
      const expectedPll = label.includes(' + ') ? `${label.split(' + ')[1]}-perm`
        : label.startsWith('PLL ') ? `${label.slice(4)}-perm` : 'PLL skip';
      if (detected?.oll === expectedOll && detected.pll === expectedPll) labelCoverage.add(label);
      else labelMisses.push(`${label}: got ${detected?.oll ?? 'none'}/${detected?.pll ?? 'none'}`);
      const result = relabelCanonicalPath(scramble, converted.path, [], undefined, null);
      if (!result.replaySolved) misses.push(`${label}: reconstructed replay unsolved`);
      if (result.notationMoves && !replayMovesSolve(scramble, result.notationMoves.map(({ move }) => move))) misses.push(`${label}: fallback notation unsolved`);
      if (result.canonicalTimesMs.join(',') !== converted.path.moves.map(({ tMs }) => tMs).join(',')) misses.push(`${label}: canonical timestamps changed`);
      if (result.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs).join(',')
        !== converted.path.moves.map(({ tMs }) => Math.max(0, tMs)).join(',')) misses.push(`${label}: saved move timestamps changed`);
      if (JSON.stringify(converted.path) !== JSON.stringify(originalPath)) misses.push(`${label}: canonical replay states mutated`);
      const matched = result.notationCandidateMatched === true;
      const rewritten = result.notationInferred === true;
      if (label.startsWith('PLL ')) {
        const name = label.slice(4);
        if (matched) pllCoverage.add(name);
        if (rewritten) rewrittenPll.add(name);
      }
      if (label.startsWith('OLL ')) {
        const caseNo = Number(label.split(' ')[1]);
        if (matched) ollCoverage.add(caseNo);
        if (rewritten) rewrittenOll.add(caseNo);
      }
      if (label.includes(' + ')) {
        if (matched) pairCoverage.add(label);
        if (rewritten) rewrittenPairs.add(label);
      }
      if (!matched) noFallback.push(`${label}: ${formatAlg(result.moves.map(({ move }) => move))}`);
      if (label.startsWith('PLL ')) {
        const times = converted.path.moves.map(({ tMs }) => tMs);
        const stop = Math.max(...times, 0);
        const opposing = 0;
        const strongTrack = Array.from({ length: Math.ceil(stop / 50) + 1 }, (_, i) => pose(i * 50, opposing));
        const strong = relabelCanonicalPath(scramble, converted.path, strongTrack, gripPose(opposing), null);
        if (strong.notationMoves || strong.notationCandidateMatched || strong.notationInferred || strong.poseFallbackMoveIndices.length) strongMisses.push(`${label}: strong tilt triggered fallback`);
        if (!strong.replaySolved || strong.canonicalTimesMs.join(',') !== times.join(',')
          || strong.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs).join(',') !== times.map((t) => Math.max(0, t)).join(',')) strongMisses.push(`${label}: strong tilt changed replay/times`);
        const roundTrip = legacyMovesToCanonicalPath(scramble, strong.moves, 0);
        if (!roundTrip || roundTrip.path.states.join('|') !== converted.path.states.join('|')
          || roundTrip.path.moves.map(({ tMs }) => tMs).join(',') !== times.join(',')) strongMisses.push(`${label}: strong tilt changed saved fixed states`);
      }
    };

    for (const name of pllNames) check(`PLL ${name}`, [...auf(1), ...parseAlg(PLL_ALGS[name]!), ...auf(3)]);
    for (let oll = 0; oll < OLL_ALGS.length; oll++) {
      check(`OLL ${oll + 1}`, [...auf(1), ...parseAlg(OLL_ALGS[oll]!), ...auf(3)]);
      for (const name of pllNames) {
        const label = `OLL ${oll + 1} + ${name}`;
        check(label, [...auf(1), ...parseAlg(OLL_ALGS[oll]!), ...auf(2), ...parseAlg(PLL_ALGS[name]!), ...auf(3)]);
      }
    }
    const missingPll = pllNames.filter((name) => !pllCoverage.has(name));
    const missingOll = Array.from({ length: OLL_ALGS.length }, (_, i) => i + 1).filter((caseNo) => !ollCoverage.has(caseNo));
    const missingPairs = Array.from({ length: OLL_ALGS.length }, (_, i) => i + 1).flatMap((oll) => pllNames.filter((pll) => !pairCoverage.has(`OLL ${oll} + ${pll}`)).map((pll) => `OLL ${oll} + ${pll}`));
    console.log({ savedLegacy: { transformedGrip: grip, nontrivialAufs: true, matchedPll: pllCoverage.size, rewrittenPll: rewrittenPll.size, matchedOll: ollCoverage.size, rewrittenOll: rewrittenOll.size, matchedOllPllPairs: pairCoverage.size, rewrittenOllPllPairs: rewrittenPairs.size, verifiedExactLabels: labelCoverage.size } });
    expect(misses, misses.join('\n')).toEqual([]);
    expect(labelMisses, labelMisses.slice(0, 40).join('\n')).toEqual([]);
    expect(labelCoverage.size).toBe(pllNames.length + OLL_ALGS.length + OLL_ALGS.length * pllNames.length);
    expect(pllCoverage.size).toBe(pllNames.length);
    expect(rewrittenPll.size).toBe(pllNames.length);
    expect(missingPll).toEqual([]);
    expect(ollCoverage.size).toBe(OLL_ALGS.length);
    expect(rewrittenOll.size).toBe(OLL_ALGS.length);
    expect(missingOll).toEqual([]);
    expect(pairCoverage.size).toBe(OLL_ALGS.length * pllNames.length);
    expect(rewrittenPairs.size).toBe(OLL_ALGS.length * pllNames.length);
    expect(missingPairs).toEqual([]);
    expect(noFallback, noFallback.slice(0, 20).join('\n')).toEqual([]);
    expect(strongMisses, strongMisses.join('\n')).toEqual([]);
  }, 90_000);

  it('does not replace a strongly measured same-grip H perm merely to shorten slice notation', () => {
    const expanded = algSteps(parseAlg(PLL_ALGS.H!)).flat();
    expect(statesEqual(applyMoves(solvedState(), expanded), applyMoves(solvedState(), parseAlg(PLL_ALGS.H!)))).toBe(true);
    const scramble = formatAlg(invertAlg(expanded));
    const times = expanded.map((_, i) => (i + 1) * 100);
    const states = expanded.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, parseAlg(scramble))]);
    const path: CanonicalVideoPath = {
      moves: expanded.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
      states,
      solved: true,
      startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL skip', pll: 'H-perm', shown: expanded, shownTimes: times },
    };
    const original = structuredClone(path);
    const weak = relabelCanonicalPath(scramble, path, [], undefined, null);
    expect(weak.notationInferred).toBe(true);
    expect(weak.notationCandidateMatched).toBe(true);
    expect(weak.notationMoves).toBeDefined();

    const strongTrack = Array.from({ length: times.at(-1)! / 50 + 1 }, (_, i) => pose(i * 50, 0));
    const result = relabelCanonicalPath(scramble, path, strongTrack, gripPose(0), null);

    expect(result.notationMoves).toBeUndefined();
    expect(result.notationInferred).not.toBe(true);
    expect(result.moves.map(({ move }) => move)).toEqual(expanded);
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.replaySolved).toBe(true);
    expect(path).toEqual(original);
  });

  it('rejects a mixed-pose slice candidate when any covered saved subturn contradicts its grip', () => {
    const expanded = algSteps(parseAlg(PLL_ALGS.H!)).flat();
    const scramble = formatAlg(invertAlg(expanded));
    const times = expanded.map((_, i) => (i + 1) * 100);
    const states = expanded.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [applyMoves(SOLVED_FACELETS, parseAlg(scramble))]);
    const path: CanonicalVideoPath = {
      moves: expanded.map((move, i) => ({ move, tMs: times[i]!, rot: 0 })),
      states,
      solved: true,
      startGrip: 0,
      lastLayer: { from: 0, view: 0, oll: 'OLL skip', pll: 'H-perm', shown: expanded, shownTimes: times },
    };
    const otherGrip = nearestGrip(gripPose(6));
    const poses: PoseSample[] = [
      pose(0, 0), pose(10, 0), { tMs: 20, q: mix(gripPose(0), gripPose(otherGrip), 0.5) },
      pose(30, otherGrip), pose(50, otherGrip), pose(100, otherGrip), pose(110, otherGrip),
      { tMs: 120, q: mix(gripPose(otherGrip), gripPose(0), 0.5) }, pose(130, 0), pose(150, 0), pose(200, 0),
    ];
    const original = structuredClone(path);
    const result = relabelCanonicalPath(scramble, path, poses, gripPose(0), null);

    expect(result.poseFallbackMoveIndices).not.toContain(0);
    expect(result.poseFallbackMoveIndices).not.toContain(1);
    expect(result.poseFallbackMoveIndices.some((index) => index >= 2)).toBe(true);
    expect(result.notationCandidateMatched).not.toBe(true);
    expect(result.notationMoves).toBeUndefined();
    expect(result.moves.some(({ move }) => ['x', 'y', 'z'].includes(move.family))).toBe(true);
    expect(result.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ endMs }) => endMs)).toEqual(times);
    expect(result.canonicalTimesMs).toEqual(times);
    expect(result.replaySolved).toBe(true);
    expect(path).toEqual(original);
  });

  it('does not relabel an arbitrary sequence merely because its intermediate state is a stock PLL', () => {
    const stock = parseAlg(PLL_ALGS.T!);
    const variant = [...stock.slice(0, 4), ...parseAlg("U U'"), ...stock.slice(4)];
    const scramble = formatAlg(invertAlg(variant));
    const times = variant.map((_, i) => (i + 1) * 100);
    const saved = variant.map((move, i) => ({ move, startMs: times[i]! - 60, endMs: times[i]!, confidence: 0.9 }));
    const path = legacyMovesToCanonicalPath(scramble, saved, 0)!.path;
    const original = structuredClone(path);
    expect(legacyLastLayer(path)?.pll).toBe('T-perm');

    const result = relabelCanonicalPath(scramble, path, [], undefined, null);

    expect(result.notationCandidateMatched).not.toBe(true);
    expect(result.notationMoves).toBeUndefined();
    expect(result.moves.map(({ endMs }) => endMs)).toEqual(path.moves.map(({ tMs }) => Math.max(0, tMs)));
    expect(result.canonicalTimesMs).toEqual(path.moves.map(({ tMs }) => tMs));
    expect(result.replaySolved).toBe(true);
    expect(path).toEqual(original);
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
