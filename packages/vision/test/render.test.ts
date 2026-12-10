import { describe, expect, it } from 'vitest';
import { WCA_SCHEME } from '@cube/contracts';
import { applyMoves, isSolvedModel, solvedCube } from '../src/sim/cube.js';
import { axisRotation, mulMat } from '../src/sim/math.js';
import { render, type Scene } from '../src/sim/render.js';
import { cellOf } from '../src/sides.js';

const R = (s: string) => s.split(' ').filter(Boolean).map((t) => ({ family: t[0] as 'R', amount: (t.endsWith("'") ? -1 : t.endsWith('2') ? 2 : 1) as 1 }));

function scene(cube = solvedCube(WCA_SCHEME), extra: Partial<Scene> = {}): Scene {
  return {
    width: 320, height: 240, focal: 300, cube,
    rot: mulMat(axisRotation(0, 0.5), axisRotation(1, -0.4)), pos: [0, 0, -14],
    light: { dir: [0, 0.6, 0.8], ambient: 0.5, diffuse: 0.5, tint: [1, 1, 1], exposure: 1.1 },
    background: { kind: 'solid', color: [0.3, 0.3, 0.3] }, hands: [], stickerHalf: 0.44, body: [0.01, 0.01, 0.01],
    noise: 0, blur: 0, seed: 1, ...extra,
  };
}

describe('stand-in renderer ground truth', () => {
  it('a solved WCA cube tilted towards the camera shows white up, green front, red right', () => {
    const { truth } = render(scene());
    expect(truth.cubeVisible).toBe(true);
    expect(truth.midTurn).toBe(false);
    expect(Object.keys(truth.sides).sort()).toEqual(['front', 'right', 'up']);
    expect(truth.sides.up).toEqual(new Array(9).fill('W'));
    expect(truth.sides.front).toEqual(new Array(9).fill('G'));
    expect(truth.sides.right).toEqual(new Array(9).fill('R'));
  });

  it('after U the front top row shows the right face colour, read left to right', () => {
    const { truth } = render(scene(applyMoves(solvedCube(WCA_SCHEME), R('U'))));
    expect(truth.sides.front!.slice(0, 3)).toEqual(['R', 'R', 'R']);
    expect(truth.sides.right!.slice(0, 3)).toEqual(['B', 'B', 'B']);
  });

  it('after R the front right column shows white (U went to F... no: D comes to F)', () => {
    const { truth } = render(scene(applyMoves(solvedCube(WCA_SCHEME), R('R'))));
    expect([2, 5, 8].map((i) => truth.sides.front![i])).toEqual(['Y', 'Y', 'Y']);
    expect([2, 5, 8].map((i) => truth.sides.up![i])).toEqual(['G', 'G', 'G']);
  });

  it('flags partial turns as mid-turn and hides stickers under a hand', () => {
    expect(render(scene(undefined, { turn: { move: R('R')[0]!, fraction: 0.5 } })).truth.midTurn).toBe(true);
    const covered = render(scene(undefined, { hands: [{ p0: [100, 240], p1: [160, 120], r: 30, color: [0.7, 0.4, 0.3] }] }));
    expect(covered.truth.sides.front!.some((c) => c === null)).toBe(true);
  });

  it('moves compose like a real cube', () => {
    const sexy = R("R U R' U'");
    let cube = solvedCube(WCA_SCHEME);
    for (let i = 0; i < 6; i++) cube = applyMoves(cube, sexy);
    expect(isSolvedModel(cube)).toBe(true);
    expect(isSolvedModel(applyMoves(solvedCube(WCA_SCHEME), sexy))).toBe(false);
  });

  it('cellOf follows the ViewSide reading order', () => {
    expect(cellOf('front', [-1, 1, 1])).toBe(0);
    expect(cellOf('up', [-1, 1, -1])).toBe(0); // back-left of the top face
    expect(cellOf('right', [1, 1, 1])).toBe(0); // front-top of the right face
    expect(cellOf('down', [-1, -1, 1])).toBe(0); // front-left of the bottom face
  });
});
