import { describe, expect, it } from 'vitest';
import { applyMove, parseAlg, solvedState } from '../src/index.js';

describe('performance budget', () => {
  it('applies at least 1 million moves per second (measured ~9M/s; 8x margin)', () => {
    const moves = parseAlg("R U R' U' F2 D L' B r M' E S2 x y' z");
    const n = 1_000_000;
    let s = solvedState();
    for (let i = 0; i < 100_000; i++) s = applyMove(s, moves[i % moves.length]!);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) s = applyMove(s, moves[i % moves.length]!);
    const seconds = (performance.now() - t0) / 1000;
    expect(n / seconds).toBeGreaterThan(1_000_000);
  });
});
