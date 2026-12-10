import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, type Move } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, isSolved, OLL_ALGS, parseAlg, PLL_ALGS } from '@cube/engine';
import { fitLastLayer, lastLayerRoutes, mirrorAlg } from '../src/lastLayerFit.js';
import { cameraTimeline, aufLeftAtStop } from '../src/realVideo.js';
import { CAM, type DecodeOutput } from '../src/decode.js';
import type { FrameObservation } from '@cube/contracts';

const stateBefore = (alg: string) => applyMoves(SOLVED_FACELETS, invertAlg(parseAlg(alg)));

describe('last-layer routes', () => {
  it('mirrors left and right', () => {
    expect(formatAlg(mirrorAlg(parseAlg("R U R' r M x F2")))).toBe(formatAlg(parseAlg("L' U' L l' M x F2")));
  });

  it('writes wide turns as wide turns and names the cases', () => {
    // OLL 18 then a G perm, as in a real solve.
    const alg = `U' ${OLL_ALGS[17]} ${PLL_ALGS.Gd}`;
    const routes = lastLayerRoutes(stateBefore(alg));
    const r = routes.find((x) => x.oll === 'OLL 18' && x.pll === 'Gd-perm' && formatAlg(x.shown).startsWith("U' Rw U R'"));
    expect(r, routes.map((x) => `${x.oll} ${x.pll}: ${formatAlg(x.shown)}`).join('\n')).toBeTruthy();
    expect(r!.shown.some((m) => m.family === 'x')).toBe(false);
  });

  it('names a mirrored algorithm by the case it solves', () => {
    // The mirror of Ga solves a G perm too, but not Ga's case; every route's PLL name must be the case.
    for (const r of lastLayerRoutes(stateBefore(PLL_ALGS.Ga!))) {
      const pll = r.shown.slice(r.ollEnd, r.pllEnd);
      const named = r.pll.replace('-perm', '');
      if (named === 'PLL skip') continue;
      const ref = parseAlg(PLL_ALGS[named]!);
      const ok = [0, 1, 2, 3].some((a) => [0, 1, 2, 3].some((b) => {
        const U = (k: number): Move[] => Array.from({ length: k }, () => ({ family: 'U', amount: 1 }));
        return applyMoves(applyMoves(SOLVED_FACELETS, invertAlg(pll)), [...U(a), ...ref, ...U(b)]) === SOLVED_FACELETS;
      }));
      expect(ok, `${r.pll}: ${formatAlg(pll)}`).toBe(true);
    }
  });
});

it('keeps shown last-layer rotations aligned with the fixed-frame steps', () => {
  const start = 'RLFBUFLRFUUURRRRRRBURFFFFFFDDDDDDDDDUUULLLLLLLUBBBBBBB';
  const route = lastLayerRoutes(start).find((r) => r.oll === 'OLL 1' && r.pll === 'Aa-perm' && r.shown.some((m) => ['x', 'y', 'z'].includes(m.family)))!;
  expect(route.shown.length).toBeGreaterThan(route.steps.length);
  let state = start;
  const states = [start, ...route.steps.map((step) => (state = applyMoves(state, step)))];
  const observations = states.flatMap((f, i) => [30, 60, 90].map((delta) => ({
    frame: i * 3 + delta / 30, tMs: i * 100 + delta, cubeFound: true, motion: [],
    sides: (['up', 'right', 'front', 'down', 'left', 'back'] as const).map((side, face) => ({ side,
      stickers: Array.from({ length: 9 }, (_, j) => ({ color: (['W', 'R', 'G', 'Y', 'O', 'B'] as const)['URFDLB'.indexOf(f[face * 9 + j]!)]!, confidence: 1 })),
    })),
  }))) as FrameObservation[];
  const fitted = fitLastLayer({ states: [start], moves: [], solved: false, log: [], score: 0 }, observations, [], Infinity, route.view)!;
  expect(fitted.solved).toBe(true);
  const displayed = cameraTimeline(fitted, 0).map((x) => x.move);
  expect(isSolved(applyMoves(start, displayed))).toBe(true);
});

it('can fit a last layer in a different yaw than the estimated hold', () => {
  const start = 'UUUUUUUUURRRRRRLDRFFFFFFDDBLRDDDLRDDLLLLLLFBFBBBBBBBFD';
  const expected = "U2 F R' F R2 U' R' U' R U R' F2";
  const route = lastLayerRoutes(start, [], 16).find((r) => formatAlg(r.shown.slice(0, r.ollEnd)) === expected)!;
  let state = start;
  const states = [state, ...route.steps.map((st) => (state = applyMoves(state, st)))];
  const observations = states.flatMap((f, i) => [30, 60, 90].map((delta) => ({
    frame: i * 3 + delta / 30, tMs: i * 100 + delta, cubeFound: true, motion: [],
    sides: (['up', 'right', 'front', 'down', 'left', 'back'] as const).map((side, face) => ({side,
      stickers: Array.from({length: 9}, (_, j) => ({color: (['W', 'R', 'G', 'Y', 'O', 'B'] as const)['URFDLB'.indexOf(f[face * 9 + j]!)]!, confidence: 1})),
    })),
  }))) as FrameObservation[];
  const result = fitLastLayer({states:[start], moves:[], solved:false, log:[], score:0}, observations, [], Infinity, 6, true)!;
  expect(result.lastLayer?.view).toBe(16);
  expect(formatAlg(result.moves.flatMap((m) => m.shown ? [m.shown] : []).slice(0, route.ollEnd))).toBe(expected);
});

describe('AUF left at the stop', () => {
  const out = (alg: string, times: number[]): DecodeOutput => {
    const moves = parseAlg(alg).map((move, i) => ({ move, tMs: times[i]!, rot: 0 }));
    const states = [applyMoves(SOLVED_FACELETS, invertAlg(parseAlg(alg)))];
    for (const m of moves) states.push(applyMoves(states.at(-1)!, [m.move]));
    return { moves, states, solved: true, log: [], score: 0 };
  };

  // Frames showing a state (as the camera sees it held in the CAM[0] hold).
  const COLOUR: Record<string, string> = { U: 'W', R: 'R', F: 'G', D: 'Y', L: 'O', B: 'B' };
  const SIDES = ['up', 'right', 'front', 'down', 'left', 'back'] as const;
  const seen = (f: string, times: number[]) => times.map((tMs) => ({
    tMs, cubeFound: true,
    sides: SIDES.map((side, s) => ({ side, stickers: Array.from({ length: 9 }, (_, i) => ({ color: COLOUR[f[CAM[0]![s * 9 + i]!]!], confidence: 1 })) })),
  })) as unknown as FrameObservation[];

  it('gives the turn when the last AUF comes after the stop and the cube is seen unsolved', () => {
    const o = out("R U R' U'", [100, 200, 300, 900]);
    expect(aufLeftAtStop(o, 500, seen(o.states[3]!, [300, 400, 500]))).toEqual({ family: 'U', amount: -1 });
  });
  it('gives no +2 when the frames at the stop show it solved (the AUF was just placed late)', () => {
    const o = out("R U R' U'", [100, 200, 300, 520]);
    expect(aufLeftAtStop(o, 500, seen(o.states[4]!, [450, 480, 500]))).toBeNull();
  });
  it('is null when the cube was solved at the stop', () => {
    expect(aufLeftAtStop(out("R U R' U'", [100, 200, 300, 400]), 500)).toBeNull();
  });
  it('is null when more than one turn was left', () => {
    expect(aufLeftAtStop(out("R U R' U'", [100, 200, 800, 900]), 500)).toBeNull();
  });
});
