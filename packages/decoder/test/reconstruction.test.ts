import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, invertAlg, isSolved, parseAlg } from '@cube/engine';
import { reconstruct, withConfidence } from '../src/reconstruction.js';
import { lastLayerMacros } from '../src/lastLayer.js';
import { canon } from '../scripts/metrics.js';

// CubeHead walkthrough, solve 1 (reconstruction from the video description).
const scramble = "R' D F D L2 R2 U F2 U2 F2 L2 U2 L F2 D' L F2 D' L'";
const steps = ["z2 y R U L2 F D2 R'", "y' U2 L U' L'", "U2 R' U2 R U R' U' R", "U R U' R' U y' R' U R", "R U' R' U' R U R' U2 R U' R'", "U' F R U R' U' R U R' U' F'", "U2 R U R' U' R' F R2 U' R' U' R U R' F'", "U'"];

describe('CFOP reconstruction JSON', () => {
  it('splits a known solve into cross, four pairs, OLL, PLL and AUF with case names', () => {
    const r = reconstruct(scramble, parseAlg(steps.join(' ')));
    expect(r.solved).toBe(true);
    expect(r.steps.map((s) => s.step)).toEqual(['Cross', 'F2L 1', 'F2L 2', 'F2L 3', 'F2L 4', 'OLL', 'PLL', 'AUF']);
    expect(r.steps.map((s) => s.moves)).toEqual(steps);
    expect(r.steps[6]!.case).toBe('T Perm');
    expect(r.steps[5]!.case).toMatch(/^OLL \d+$/);
  });

  it('names an x-cross and the pair solved with it', () => {
    // Undo a pair and the cross together, so the first step finishes both.
    const r = reconstruct("R U R' F2", parseAlg("F2 R U' R'"));
    expect(r.steps[0]!.step).toMatch(/Cross/);
  });
});

describe('per-fact confidence', () => {
  it('is the score margin to the best alternative that disagrees with the fact, as a logistic', () => {
    const best = { moves: parseAlg(steps.join(' ')), score: 100 };
    // Solving by undoing the scramble passes through none of the CFOP path's step states and names no PLL.
    const other = { moves: invertAlg(parseAlg(scramble)), score: 96 };
    // The same path, scored lower: agrees with every fact.
    const same = { moves: best.moves, score: 80 };
    const r = withConfidence(reconstruct(scramble, best.moves), best, [other, same], 12);
    const sig = (m: number) => Math.round(1000 / (1 + Math.exp(-m / 4))) / 1000;
    expect(r.steps[0]!.confidence).toBe(sig(4));
    expect(r.steps.find((s) => s.step === 'PLL')!.caseConfidence).toBe(sig(4));
    // The solved state at the end is on both paths: only the lower bound (margin to the worst alternative).
    expect(r.steps[r.steps.length - 1]!.confidence).toBe(sig(20));
    expect(withConfidence(reconstruct(scramble, best.moves), best, [], 12).steps[0]!.confidence).toBeUndefined();
  });
});

describe('last-layer macros', () => {
  it('reach the state after any OLL algorithm for the case, and solve from any oriented last layer', () => {
    let st = applyMoves(SOLVED_FACELETS, parseAlg(scramble));
    for (const s of steps.slice(0, 5)) st = applyMoves(st, parseAlg(s));
    const afterOll = applyMoves(st, parseAlg(steps[5]!));
    const olls = lastLayerMacros(st);
    expect(olls.some((m) => canon(m.facelets) === canon(afterOll))).toBe(true);
    const plls = lastLayerMacros(afterOll);
    expect(plls.some((m) => [0, 1, 2, 3].some((k) => isSolved(applyMoves(m.facelets, parseAlg(['', 'U', 'U2', "U'"][k]!)))))).toBe(true);
  });
});
