import { describe, expect, it } from 'vitest';
import { applyMoves, invertAlg, parseAlg, reframe, solvedState } from '../src/index.js';
import {
  caseOf,
  classifyCornerPerm,
  classifyEdgeOrientation,
  classifyOll,
  classifyPll,
  ollKey,
  OLL_ALGS,
  PLL_ALGS,
  pllKey,
} from '../src/cases.js';
import { CO, CP, EO, EP } from '../src/cubie.js';
import { rng } from './helpers.js';

/** The case an algorithm solves, with extra moves done before it (`pre` applied to solved first). */
const caseWith = (alg: string, pre: string) =>
  reframe(applyMoves(solvedState(), [...parseAlg(pre), ...invertAlg(parseAlg(alg))]), { D: 'D' })!;

const f2lSolved = (s: Uint8Array) =>
  [4, 5, 6, 7].every((i) => s[CP + i] === i && s[CO + i] === 0) &&
  [4, 5, 6, 7, 8, 9, 10, 11].every((i) => s[EP + i] === i && s[EO + i] === 0);

const AUFS = ['', 'U', 'U2', "U'"];

describe('OLL table', () => {
  it('has 57 distinct cases, each algorithm preserving F2L', () => {
    const keys = new Set(OLL_ALGS.map((a) => ollKey(caseOf(a))));
    expect(keys.size).toBe(57);
    OLL_ALGS.forEach((a) => expect(f2lSolved(caseOf(a))).toBe(true));
  });

  it('matches the standard grouping by edge shape (8 dot, 7 OCLL, 15 line, 27 L)', () => {
    const byShape: Record<string, number[]> = {};
    OLL_ALGS.forEach((a, i) => (byShape[classifyEdgeOrientation(caseOf(a))] ??= []).push(i + 1));
    expect(byShape.dot).toEqual([1, 2, 3, 4, 17, 18, 19, 20]);
    expect(byShape.oriented).toEqual([21, 22, 23, 24, 25, 26, 27]);
    expect(byShape.line).toEqual([13, 14, 15, 16, 33, 34, 39, 40, 45, 46, 51, 52, 55, 56, 57]);
    expect(byShape.L).toHaveLength(27);
  });

  it('recognises every case under any pre-AUF and any permutation of the last layer', () => {
    const rand = rng(20);
    const plls = Object.values(PLL_ALGS);
    OLL_ALGS.forEach((alg, i) => {
      const pre = `${plls[Math.floor(rand() * plls.length)]} ${AUFS[Math.floor(rand() * 4)]}`;
      expect(classifyOll(caseWith(alg, pre))).toBe(i + 1);
    });
    expect(classifyOll(solvedState())).toBe(0);
  });

  it('recognises cases solved by independent algorithms', () => {
    expect(classifyOll(caseOf("L' U' L U' L' U2 L"))).toBe(26);
    expect(classifyOll(caseOf("L' U2 L U L' U L"))).toBe(27);
    expect(classifyOll(caseOf("F R U R' U' R U R' U' R U R' U' F'"))).toBe(21);
    expect(classifyOll(caseOf("f R U R' U' f'"))).toBe(44);
    expect(classifyOll(caseOf("f' L' U' L U f"))).toBe(43);
    expect(classifyOll(caseOf("y2 F R U R' U' F' y2"))).toBe(45);
  });
});

describe('PLL table', () => {
  it('has 21 distinct cases that preserve F2L and orientation', () => {
    const keys = new Set(Object.values(PLL_ALGS).map((a) => pllKey(caseOf(a))));
    expect(keys.size).toBe(21);
    for (const a of Object.values(PLL_ALGS)) {
      const s = caseOf(a);
      expect(f2lSolved(s)).toBe(true);
      expect(classifyOll(s)).toBe(0);
    }
  });

  it('recognises every case under any pre-AUF and final AUF', () => {
    for (const [name, alg] of Object.entries(PLL_ALGS)) {
      for (const before of AUFS) {
        for (const after of AUFS) expect(classifyPll(caseWith(`${before} ${alg} ${after}`, ''))).toBe(name);
      }
    }
    expect(classifyPll(caseOf('U'))).toBe('solved');
  });

  it('recognises cases solved by independent algorithms', () => {
    expect(classifyPll(caseOf("R U' R U R U R U' R' U' R2"))).toBe('Ua');
    expect(classifyPll(caseOf("R2 U R U R' U' R' U' R' U R'"))).toBe('Ub');
  });

  it('corner-only and edge-only cases move only those pieces', () => {
    const fixed = (s: Uint8Array, base: number) => [0, 1, 2, 3].every((i) => s[base + i] === i);
    // Up to AUF: some U^k makes the untouched piece type line up.
    const fixedUpToAuf = (alg: string, base: number) => AUFS.some((u) => fixed(caseWith(`${alg} ${u}`, ''), base));
    for (const p of ['Aa', 'Ab', 'E']) expect(fixedUpToAuf(PLL_ALGS[p]!, EP)).toBe(true);
    for (const p of ['Ua', 'Ub', 'H', 'Z']) expect(fixedUpToAuf(PLL_ALGS[p]!, CP)).toBe(true);
    for (const p of ['T', 'Y', 'Ja', 'Gc', 'Na']) {
      expect(fixedUpToAuf(PLL_ALGS[p]!, EP) || fixedUpToAuf(PLL_ALGS[p]!, CP)).toBe(false);
    }
  });

  it('classifies corner cases for 2-look PLL by headlights', () => {
    for (const p of ['T', 'Aa', 'Ab', 'Ja', 'Jb', 'Ra', 'Rb', 'F', 'Ga', 'Gb', 'Gc', 'Gd']) {
      expect(classifyCornerPerm(caseOf(PLL_ALGS[p]!))).toBe('adjacent swap');
    }
    for (const p of ['Y', 'V', 'Na', 'Nb', 'E']) expect(classifyCornerPerm(caseOf(PLL_ALGS[p]!))).toBe('diagonal swap');
    for (const p of ['Ua', 'Ub', 'H', 'Z']) expect(classifyCornerPerm(caseOf(PLL_ALGS[p]!))).toBe('solved');
  });
});
