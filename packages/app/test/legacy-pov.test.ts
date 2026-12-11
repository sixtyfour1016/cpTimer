import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, type TimedMove } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, isSolved, parseAlg } from '@cube/engine';
import { gripPose, nearestGrip } from '../src/cube3d/pov.js';
import { legacyMovesToCanonicalPath, relabelCanonicalPath } from '../src/camera/canonical-pov.js';
import { replayMovesSolve } from '../src/camera/decode.worker.js';

const base = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const timed = (alg: string, times: number[]): TimedMove[] => parseAlg(alg).map((move, i) => ({ move, startMs: times[i]! - 60, endMs: times[i]!, confidence: .73 }));
const notation = (moves: readonly TimedMove[]) => formatAlg(moves.map(({ move }) => move));

describe('legacy video POV bridge', () => {
  it('converts stored rotations to exact fixed-frame transitions without changing turn times', () => {
    const scramble = 'R U F2';
    const legacy = timed('x U2 y R\' F\'', [40, 140, 240, 340, 440]);
    const before = applyMoves(base, parseAlg(scramble));
    const result = legacyMovesToCanonicalPath(scramble, legacy, 900);

    expect(result).not.toBeNull();
    expect(result!.path.origin).toBe('saved-legacy-notation');
    expect(result!.path.moves.map(({ move }) => move)).toEqual(parseAlg("F2 U' R'"));
    expect(result!.path.moves.map(({ tMs }) => tMs)).toEqual([1040, 1240, 1340]);
    expect(result!.path.states).toHaveLength(4);
    expect(result!.path.states[0]).toBe(before);
    expect(result!.path.states).toEqual(result!.path.moves.reduce<string[]>((states, { move }) => [
      ...states,
      applyMoves(states.at(-1)!, [move]),
    ], [before]));
    expect(isSolved(result!.path.states.at(-1)!)).toBe(true);
  });

  it('preserves leading and mid-solve rotations, wide and slice turns, and their recorded timing', () => {
    const legacyAlg = "x M r U' y S f' E";
    const fixedSolution = parseAlg("R L' L F' R' L L' F B'");
    const scramble = formatAlg(invertAlg(fixedSolution));
    const moves = timed(legacyAlg, [-1, 100, 200, 300, 350, 400, 500, 600]);
    expect(isSolved(applyMoves(base, [...parseAlg(scramble), ...moves.map(({ move }) => move)]))).toBe(true);
    const result = legacyMovesToCanonicalPath(scramble, moves, 1000);

    expect(result).not.toBeNull();
    expect(result!.path.moves.map(({ move }) => move)).toEqual(fixedSolution);
    expect(result!.path.moves.map(({ tMs }) => tMs)).toEqual([1100, 1100, 1200, 1300, 1400, 1400, 1500, 1600, 1600]);
    const expectedStates = [applyMoves(base, parseAlg(scramble))];
    for (const { move } of result!.path.moves) expectedStates.push(applyMoves(expectedStates.at(-1)!, [move]));
    expect(result!.path.states).toEqual(expectedStates);
    expect(result!.path.states.at(-1)).toBe(base);
  });

  it('refuses unsolved or invalid legacy data without manufacturing transitions', () => {
    expect(legacyMovesToCanonicalPath('R U', timed('R', [100]), 500)).toBeNull();
    expect(legacyMovesToCanonicalPath('not a scramble', timed('R', [100]), 500)).toBeNull();
    expect(legacyMovesToCanonicalPath('R', timed('R', [100]), Number.NaN)).toBeNull();
  });

  it('relabels a saved Aa-perm reconstruction with leading and mid-solve rotations at a known grip', () => {
    // Example regression, not Kelvin's actual solve: Aa perm with explicit view rotations.
    const aa = parseAlg("R' U R' D2 R U' R' D2 R2");
    const scramble = formatAlg(invertAlg(aa));
    const legacy = timed("x R' B R' F2 y' B L' B' R2 B2", [-1, 80, 190, 300, 410, 460, 520, 630, 740, 850, 960]);
    expect(isSolved(applyMoves(base, [...parseAlg(scramble), ...legacy.map(({ move }) => move)]))).toBe(true);
    const result = legacyMovesToCanonicalPath(scramble, legacy, 0);
    expect(result).not.toBeNull();
    expect(result!.path.moves.map(({ move }) => move)).toEqual(aa);
    const grip = nearestGrip(gripPose(7));
    const relabeled = relabelCanonicalPath(scramble, result!.path, [], gripPose(grip), null);

    let state = applyMoves(base, parseAlg(scramble));
    const expectedStates = [state];
    for (const move of aa) expectedStates.push(state = applyMoves(state, [move]));
    expect(result!.path.states).toEqual(expectedStates);
    expect(notation(relabeled.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)))).toBe("D' R D' L2 D R' D' L2 D2");
    expect(relabeled.moves.filter(({ endMs }) => endMs >= 0).map(({ endMs }) => endMs)).toEqual([80, 190, 300, 410, 520, 630, 740, 850, 960]);
    expect(relabeled.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ startMs, endMs }) => [startMs, endMs])).toEqual([80, 190, 300, 410, 520, 630, 740, 850, 960].map((endMs) => [endMs - 60, endMs]));
    expect(relabeled.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family)).map(({ confidence }) => confidence)).toEqual(Array(aa.length).fill(.73));
    expect(relabeled.replaySolved).toBe(true);
    expect(replayMovesSolve(scramble, relabeled.moves.map(({ move }) => move))).toBe(true);
  });
});
