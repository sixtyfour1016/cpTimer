import { describe, expect, it } from 'vitest';
import { conv3x3, dense, run, type ConvLayer, type DenseLayer } from '../src/refiner/cnn.js';
import { patchHomography, warpPatch } from '../src/refiner/faceRefiner.js';
import { applyH } from '../src/lattice.js';

describe('refiner cnn', () => {
  it('computes a padded 3x3 convolution with stride and ReLU', () => {
    // One input channel 3x3 of ones; kernel of ones: output at each pixel = number of in-bounds neighbours.
    const x = { c: 1, h: 3, w: 3, data: new Float32Array(9).fill(1) };
    const l: ConvLayer = { kind: 'conv', inC: 1, outC: 1, stride: 1, w: new Float32Array(9).fill(1), b: new Float32Array([0]), relu: true };
    expect(Array.from(conv3x3(x, l).data)).toEqual([4, 6, 4, 6, 9, 6, 4, 6, 4]);
    const s2 = conv3x3(x, { ...l, stride: 2, b: new Float32Array([-5]) });
    expect([s2.h, s2.w]).toEqual([2, 2]);
    expect(Array.from(s2.data)).toEqual([0, 0, 0, 0]); // 4 - 5 < 0 clipped, 4 - 5 ... all corners
  });

  it('chains conv and dense layers in PyTorch flatten order', () => {
    const conv: ConvLayer = { kind: 'conv', inC: 1, outC: 2, stride: 2, w: new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0]), b: new Float32Array([0, 10]), relu: true };
    const fc: DenseLayer = { kind: 'dense', inN: 8, outN: 1, w: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8]), b: new Float32Array([0]), relu: false };
    const x = { c: 1, h: 4, w: 4, data: Float32Array.from({ length: 16 }, (_, i) => i) };
    // Channel 0 = x at (0,0),(0,2),(2,0),(2,2) = 0,2,8,10; channel 1 = 10 - same = 10,8,2,0.
    expect(Array.from(run([conv, fc], x))).toEqual([0 * 1 + 2 * 2 + 8 * 3 + 10 * 4 + 10 * 5 + 8 * 6 + 2 * 7 + 0 * 8]);
    expect(Array.from(dense(new Float32Array([1, -1]), { kind: 'dense', inN: 2, outN: 1, w: new Float32Array([1, 2]), b: new Float32Array([0]), relu: true }))).toEqual([0]);
  });
});

describe('refiner patch', () => {
  it('maps the quad onto the patch inner square', () => {
    const quad: [number, number][] = [[100, 50], [160, 60], [150, 120], [90, 110]];
    const H = patchHomography(quad, 64, 11)!;
    const back = ([[11, 11], [53, 11], [53, 53], [11, 53]] as const).map(([u, v]) => applyH(H, u, v));
    back.forEach((p, i) => { expect(p[0]).toBeCloseTo(quad[i]![0], 6); expect(p[1]).toBeCloseTo(quad[i]![1], 6); });
  });

  it('samples like PIL bilinear perspective (pixel centres at +0.5)', () => {
    // Horizontal ramp: pixel x has value 4x. Patch scale 2 along x reads input x' = 2(x + 0.5) - 0.5.
    const W = 64, Hh = 8;
    const data = new Uint8ClampedArray(W * Hh * 4);
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) data.set([4 * x, 4 * x, 4 * x, 255], (y * W + x) * 4);
    const t = warpPatch({ width: W, height: Hh, data }, [2, 0, 0, 0, 1, 0, 0, 0, 1], 16);
    const value = (x: number) => (t.data[x]! * 0.25 + 0.45) * 255 / 4;
    expect(value(0)).toBeCloseTo(0.5, 3);
    expect(value(1)).toBeCloseTo(2.5, 3);
    expect(value(4)).toBeCloseTo(8.5, 3);
  });
});
