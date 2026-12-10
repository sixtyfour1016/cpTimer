import { describe, expect, it } from 'vitest';
import type { TimedMove } from '@cube/contracts';
import { applyMove, formatAlg, invertAlg, parseAlg } from '@cube/engine';
import {
  CROSS_VIEW, DEFAULT_VIEW, LAST_LAYER_VIEW, crossOnDown, focusAt, focusViews, newlySolvedSlots, pairView,
  shortestYaw, slotSolved, tweenView,
} from '../src/cube3d/focus.js';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const apply = (alg: string, from = SOLVED) => parseAlg(alg).reduce(applyMove, from);
/** Moves of `alg`, 100 ms each, starting at `t0`. */
const timed = (alg: string, t0: number): TimedMove[] =>
  parseAlg(alg).map((m, i) => ({ move: m, startMs: t0 + i * 100, endMs: t0 + i * 100 + 80, confidence: 1 }));

describe('shortestYaw', () => {
  it('takes the short way round', () => {
    expect(shortestYaw(170, -170)).toBe(190);
    expect(shortestYaw(-170, 170)).toBe(-190);
    expect(shortestYaw(-34, -40)).toBe(-40);
    expect(shortestYaw(0, 360)).toBe(0);
    expect(shortestYaw(10, 10)).toBe(10);
  });
  it('tween starts at from, ends at to', () => {
    expect(tweenView({ yaw: 170, pitch: 0 }, { yaw: -170, pitch: 10 }, 0)).toEqual({ yaw: 170, pitch: 0 });
    expect(tweenView({ yaw: 170, pitch: 0 }, { yaw: -170, pitch: 10 }, 1)).toEqual({ yaw: 190, pitch: 10 });
  });
});

describe('slot detection', () => {
  const cases: Array<[string, string]> = [
    ['FR', "R U R' U'"], ['FL', "L' U' L U"], ['BR', "R' U' R U"], ['BL', "L U L' U'"],
  ];
  it('newlySolvedSlots reports the slot that changed from unsolved to solved', () => {
    // R U R' U' disturbs FR... build before = state after the alg, after = solved.
    const before = apply("R U R' U'");
    expect(slotSolved(before, 'FR')).toBe(false);
    expect(newlySolvedSlots(before, SOLVED)).toContain('FR');
    expect(newlySolvedSlots(SOLVED, SOLVED)).toEqual([]);
    const b2 = apply("L' U' L U");
    expect(newlySolvedSlots(b2, SOLVED)).toContain('FL');
    expect(newlySolvedSlots(apply("L U L' U'"), SOLVED)).toContain('BL');
    expect(newlySolvedSlots(apply("R' U' R U"), SOLVED)).toContain('BR');
  });
  it('reports the render-frame slot after a y rotation', () => {
    const broken = apply("R U R' U'"); // physical front-right slot disturbed
    expect(slotSolved(broken, 'FR')).toBe(false);
    const rotated = apply('y', broken); // y moves the front-right slot to the front-left
    expect(slotSolved(rotated, 'FR')).toBe(true);
    expect(slotSolved(rotated, 'FL')).toBe(false);
    expect(newlySolvedSlots(rotated, apply('y', SOLVED))).toEqual(['FL']);
  });
  it('detects the cross on the render D face only', () => {
    expect(crossOnDown(SOLVED)).toBe(true);
    expect(crossOnDown(apply('x2'))).toBe(true); // rotations keep it on D
    expect(crossOnDown(apply('R U R U'))).toBe(false);
  });
});

describe('focusViews', () => {
  // Scramble leaves FR slot broken; "solving" does the inverse so the FR pair is solved in the render frame.
  const scramble = "R U R' U'";
  const solve = formatAlg(invertAlg(parseAlg(scramble)));
  const moves = timed(solve, 1000);
  const steps = [
    { step: 'cross', startMs: 0, endMs: 900 },
    { step: 'f2l-1', startMs: 900, endMs: 1500 },
    { step: 'oll', startMs: 1500, endMs: 1800 },
    { step: 'pll', startMs: 1800, endMs: 2000 },
    { step: 'auf', startMs: 2000, endMs: 2100 },
  ];
  const segs = focusViews(scramble, moves, steps);

  it('looks from below at the cross, uses the slot yaw for pairs and the front/top view for the last layer', () => {
    expect(segs[0]!.view).toEqual(CROSS_VIEW);
    expect(CROSS_VIEW.pitch).toBeGreaterThan(0);
    expect(segs[1]!.view).toEqual(pairView('FR'));
    expect(segs[2]!.view).toEqual(LAST_LAYER_VIEW);
    expect(segs[3]!.view).toEqual(LAST_LAYER_VIEW);
    expect(segs[4]!.view).toEqual(LAST_LAYER_VIEW);
  });
  it('maps slots to yaw', () => {
    expect(pairView('FR').yaw).toBe(-40);
    expect(pairView('FL').yaw).toBe(40);
    expect(pairView('BR').yaw).toBe(-140);
    expect(pairView('BL').yaw).toBe(140);
  });
  it('picks the render-frame slot after a mid-solve y rotation', () => {
    // After y the solver's front is the old right face, so the same slot is solved with F instead of R.
    const mv = timed("y U F U' F'", 100);
    const s = focusViews("R U R' U'", mv, [{ step: 'f2l-1', startMs: 0, endMs: 600 }]);
    expect(s[0]!.view).toEqual(pairView('FL'));
    // Without the rotation the same slot is FR.
    const s2 = focusViews("R U R' U'", timed("U R U' R'", 100), [{ step: 'f2l-1', startMs: 0, endMs: 600 }]);
    expect(s2[0]!.view).toEqual(pairView('FR'));
  });
  it('falls back to the previous target when no slot is found, and to default for unknown steps', () => {
    const s = focusViews(scramble, moves, [
      { step: 'cross', startMs: 0, endMs: 900 },
      { step: 'f2l-2', startMs: 1500, endMs: 1600 }, // nothing changes here
      { step: 'weird', startMs: 1600, endMs: 1700 },
    ]);
    expect(s[1]!.view).toEqual(s[0]!.view);
    expect(s[2]!.view).toEqual(DEFAULT_VIEW);
  });
  it('cross not on D gives the default view', () => {
    const s = focusViews("R U R U", [], [{ step: 'cross', startMs: 0, endMs: 10 }]);
    expect(s[0]!.view).toEqual(DEFAULT_VIEW);
  });
  it('focusAt picks the segment containing the time, default before the first', () => {
    expect(focusAt(segs, -500)).toEqual(DEFAULT_VIEW);
    expect(focusAt(segs, 100)).toEqual(CROSS_VIEW);
    expect(focusAt(segs, 1000)).toEqual(pairView('FR'));
    expect(focusAt(segs, 1900)).toEqual(LAST_LAYER_VIEW);
    expect(focusAt(segs, 99999)).toEqual(LAST_LAYER_VIEW);
  });
});
