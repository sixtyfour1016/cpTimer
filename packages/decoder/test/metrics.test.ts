import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, parseAlg } from '@cube/engine';
import { canon, stateLcs } from '../scripts/metrics.js';

describe('decoder metrics', () => {
  it('treats whole-cube rotations as the same state', () => {
    const s = applyMoves(SOLVED_FACELETS, parseAlg("R U F' L2 D"));
    expect(canon(applyMoves(s, parseAlg('x2')))).toBe(canon(s));
    expect(canon(applyMoves(s, parseAlg('y z')))).toBe(canon(s));
    expect(canon(applyMoves(s, parseAlg('R')))).not.toBe(canon(s));
  });

  it('credits a fixed-frame decode of a solution that starts with a rotation', () => {
    const scramble = "R U F' L2 D B";
    // After x2, the solver's F' is the fixed frame's B', and D' is U'.
    const fixed = ["L'", "B'", "U'"];
    const states = [applyMoves(SOLVED_FACELETS, parseAlg(scramble))];
    for (const m of fixed) states.push(applyMoves(states[states.length - 1]!, parseAlg(m)));
    expect(stateLcs(scramble, "x2 L' F' D'", states)).toEqual({ matched: 4, total: 4 });
  });
});

import { topK } from '../src/decode.js';
describe('decoder beam selection', () => {
  it('keeps the k best, best first, like a full sort', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const xs = Array.from({ length: 500 }, (_, i) => ({ score: Math.round(rnd() * 50), i }));
    const want = [...xs].sort((a, b) => b.score - a.score).slice(0, 37).map((x) => x.score);
    expect(topK([...xs], 37).map((x) => x.score)).toEqual(want);
    expect(topK(xs.slice(0, 5), 37)).toHaveLength(5);
  });
});
