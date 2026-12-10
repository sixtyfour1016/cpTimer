import { describe, expect, it } from 'vitest';
import type { Move, MoveFamily } from '@cube/contracts';
import { cameraSlab } from '../src/decode.js';
import { slabLabels } from '../../vision/scripts/export-motion.js';
import { fromMotionCues, toMotionCues, type SlabProbs } from '../../vision/src/refiner/turnReader.js';

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];

describe('turn evidence conventions', () => {
  it('decoder slab/direction agrees with the training labels for every face turn', () => {
    for (const family of ['U', 'D', 'R', 'L', 'F', 'B'] as MoveFamily[]) {
      for (const amount of [1, -1] as const) {
        const m: Move = { family, amount };
        const [k, dir] = cameraSlab(m);
        const y = slabLabels(m, IDENTITY);
        expect(y.filter(Boolean)).toHaveLength(1);
        expect(y[k]).toBe(dir > 0 ? 1 : 2);
      }
    }
  });

  it('R and L\' turn the same way about +x; U and D\' the same way about +y', () => {
    expect(cameraSlab({ family: 'R', amount: 1 })[1]).toBe(cameraSlab({ family: 'L', amount: -1 })[1]);
    expect(cameraSlab({ family: 'U', amount: 1 })[1]).toBe(cameraSlab({ family: 'D', amount: -1 })[1]);
    expect(cameraSlab({ family: 'R', amount: 2 })[1]).toBe(0);
  });

  it('slab probabilities survive the MotionCue round trip', () => {
    const p: SlabProbs = Array.from({ length: 9 }, (_, k) => (k === 5 ? [0.1, 0.85, 0.05] : [1, 0, 0]) as [number, number, number]);
    const back = fromMotionCues(toMotionCues(p));
    expect(back[5]![1]).toBeCloseTo(0.85, 6);
    expect(back[5]![2]).toBeCloseTo(0.05, 6);
    expect(back[0]).toEqual([1, 0, 0]);
  });
});
