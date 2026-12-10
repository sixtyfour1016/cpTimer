import { describe, expect, it } from 'vitest';
import type { Move } from '@cube/contracts';
import { parseAlg } from '@cube/engine';
import * as worker from '../src/camera/decode.worker.js';

const replayMovesSolve = (worker as unknown as {
  replayMovesSolve?: (scramble: string, moves: readonly Move[]) => boolean;
}).replayMovesSolve;

describe('decode worker replay verification', () => {
  it('accepts only move timelines that solve the supplied scramble', () => {
    expect(replayMovesSolve).toBeTypeOf('function');
    expect(replayMovesSolve!('R U F', parseAlg("F' U' R'"))).toBe(true);
    expect(replayMovesSolve!('R U F', parseAlg("F' U'"))).toBe(false);
  });
});
