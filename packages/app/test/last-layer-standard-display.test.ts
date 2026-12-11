import { describe, expect, it } from 'vitest';
import { applyMoves, formatAlg, invertAlg, OLL_ALGS, parseAlg, PLL_ALGS } from '@cube/engine';
import { toSolveRecord } from '@cube/coach';
import type { Step } from '@cube/coach';
import { buildReconLines, reconText } from '../src/components/SolveDialog.js';
import { standardLastLayerMoves } from '../src/components/reconstruction-display.js';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

describe('saved last-layer standard notation', () => {
  it('uses the preferred OLL and PLL algorithms when turn count and full effect match', () => {
    const oll = parseAlg(OLL_ALGS[56]!);
    const ollStart = applyMoves(SOLVED, invertAlg(oll));
    expect(standardLastLayerMoves('oll', 'OLL 57', oll, ollStart, applyMoves(ollStart, oll))).toEqual(oll);

    const pll = parseAlg(PLL_ALGS.Aa!);
    const pllStart = applyMoves(SOLVED, invertAlg(pll));
    expect(standardLastLayerMoves('pll', 'Aa-perm', pll, pllStart, SOLVED)).toEqual(pll);
  });

  it('standardizes a catalog algorithm with a pre-AUF in the same step', () => {
    const observed = parseAlg(`U ${OLL_ALGS[56]}`);
    const start = applyMoves(SOLVED, invertAlg(observed));

    const candidate = standardLastLayerMoves('oll', 'OLL 57', observed, start, SOLVED);
    expect(candidate).toBeDefined();
    expect(candidate!.filter(({ family }) => !['x', 'y', 'z'].includes(family))).toHaveLength(observed.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length);
    expect(applyMoves(start, candidate!)).toBe(SOLVED);
  });

  it('standardizes a post-AUF inside the same step', () => {
    const observed = parseAlg(`${OLL_ALGS[56]} U'`);
    const start = applyMoves(SOLVED, invertAlg(observed));

    const candidate = standardLastLayerMoves('oll', 'OLL 57', observed, start, SOLVED);
    expect(candidate).toBeDefined();
    expect(candidate!.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length)
      .toBe(observed.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length);
    expect(applyMoves(start, candidate!)).toBe(SOLVED);
  });

  it('standardizes a catalog algorithm executed under a replayable y setup', () => {
    const observed = parseAlg(`y ${PLL_ALGS.Aa} y'`);
    const start = applyMoves(SOLVED, invertAlg(observed));

    const candidate = standardLastLayerMoves('pll', 'Aa-perm', observed, start, SOLVED);
    expect(candidate).toBeDefined();
    expect(candidate!.filter(({ family }) => family === 'y')).toHaveLength(2);
    expect(candidate!.filter(({ family }) => !['x', 'y', 'z'].includes(family))).toHaveLength(observed.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length);
    expect(applyMoves(start, candidate!)).toBe(SOLVED);
  });

  it('rejects a different exact state in the same AUF-insensitive PLL class', () => {
    const observed = parseAlg(PLL_ALGS.Aa!);
    const start = applyMoves(SOLVED, invertAlg(observed));
    const wrongSharedState = applyMoves(SOLVED, parseAlg('U'));

    expect(wrongSharedState).not.toBe(SOLVED);
    expect(applyMoves(start, observed)).toBe(SOLVED);
    expect(standardLastLayerMoves('pll', 'Aa-perm', observed, start, wrongSharedState)).toBeUndefined();
  });

  it('does not standardize endpoint-equivalent sequences with a different turn count', () => {
    const standard = parseAlg(OLL_ALGS[56]!);
    const padded = [...standard, ...parseAlg("R R' F F'")];
    expect(applyMoves(SOLVED, padded)).toBe(applyMoves(SOLVED, standard));
    const start = applyMoves(SOLVED, invertAlg(standard));
    expect(standardLastLayerMoves('oll', 'OLL 57', padded, start, applyMoves(start, standard))).toBeUndefined();
  });

  it('does not standardize equal-length sequences with a different exact state effect', () => {
    const standard = parseAlg(PLL_ALGS.Aa!);
    const wrong = [...standard];
    wrong[1] = { family: 'U', amount: 1 };
    const start = applyMoves(SOLVED, invertAlg(standard));
    expect(wrong).toHaveLength(standard.length);
    expect(applyMoves(start, wrong)).not.toBe(SOLVED);
    expect(standardLastLayerMoves('pll', 'Aa-perm', wrong, start, applyMoves(start, wrong))).toBeUndefined();
  });

  it('checks the exact OLL 57 and Aa user strings against every AUF/yaw variant', () => {
    const reported = [
      { step: 'oll' as const, caseName: 'OLL 57', alg: "U' R U R' U' R' L F R F' L'", standard: OLL_ALGS[56]! },
      { step: 'pll' as const, caseName: 'Aa-perm', alg: "U' R2 F2 R' B' R F2 R2' R' R2 B R'", standard: PLL_ALGS.Aa! },
    ];
    const aufs = ['', 'U', 'U2', "U'"];
    const yawSetups = [['', ''], ['y', "y'"], ['y2', 'y2'], ["y'", 'y']] as const;
    for (const item of reported) {
      const observed = parseAlg(item.alg);
      const observedTurns = observed.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length;
      const observedEffect = applyMoves(SOLVED, observed);
      const eligible = aufs.flatMap((preAuf) => yawSetups.flatMap(([yaw, unwindYaw]) => aufs.map((postAuf) => {
        const candidate = parseAlg([preAuf, yaw, item.standard, unwindYaw, postAuf].filter(Boolean).join(' '));
        const turns = candidate.filter(({ family }) => !['x', 'y', 'z'].includes(family)).length;
        return turns === observedTurns && applyMoves(SOLVED, candidate) === observedEffect ? formatAlg(candidate) : undefined;
      }))).filter((candidate): candidate is string => candidate !== undefined);
      expect(observedTurns).toBe(item.step === 'oll' ? 11 : 12);
      expect(eligible).toHaveLength(item.step === 'oll' ? 2 : 0);
      const start = applyMoves(SOLVED, invertAlg(observed));
      const normalized = standardLastLayerMoves(item.step, item.caseName, observed, start, SOLVED);
      expect(normalized !== undefined).toBe(item.step === 'oll');
      if (normalized) expect(applyMoves(start, normalized)).toBe(SOLVED);
    }
  });

  it('standardizes complete saved OLL and PLL steps in the Move list and copied reconstruction only', () => {
    const solution = parseAlg(`${OLL_ALGS[56]} ${PLL_ALGS.Aa}`);
    const scramble = formatAlg(invertAlg(solution));
    const savedMoves = solution.map((move, i) => ({ move, startMs: i * 100, endMs: (i + 1) * 100, confidence: 0.95 }));
    const solve = {
      id: 'synthetic-last-layer', scramble, timeMs: savedMoves.length * 100, penalty: 'OK' as const, finishedAt: 1,
      reconstruction: { source: 'video' as const, moves: savedMoves },
    };
    const record = toSolveRecord(solve);
    const originalRecord = structuredClone(record);
    const ollEndMs = parseAlg(OLL_ALGS[56]!).length * 100;
    const steps: Step[] = [
      { method: 'CFOP', step: 'oll', startMs: 0, endMs: ollEndMs, recognitionMs: 0, executionMs: ollEndMs, moveCount: 6, caseName: 'OLL 57' },
      { method: 'CFOP', step: 'pll', startMs: ollEndMs, endMs: savedMoves.length * 100, recognitionMs: 0, executionMs: savedMoves.length * 100 - ollEndMs, moveCount: 9, caseName: 'Aa-perm' },
    ];

    const lines = buildReconLines(record, [], steps, 'lower', savedMoves);

    expect(lines.map(({ moves }) => moves)).toEqual([OLL_ALGS[56], PLL_ALGS.Aa]);
    expect(reconText(lines)).toBe(`${OLL_ALGS[56]} // OLL 57\n${PLL_ALGS.Aa} // PLL Aa`);
    expect(lines.map(({ seconds }) => seconds)).toEqual([ollEndMs / 1000, (savedMoves.length * 100 - ollEndMs) / 1000]);
    expect(record).toEqual(originalRecord);
  });

  it('leaves manually supplied reconstruction text untouched when standardization is disabled', () => {
    const standard = parseAlg(OLL_ALGS[56]!);
    const observed = [...parseAlg("x x'"), ...standard];
    const scramble = formatAlg(invertAlg(observed));
    const savedMoves = observed.map((move, i) => ({ move, startMs: i * 100, endMs: (i + 1) * 100, confidence: 1 }));
    const record = toSolveRecord({
      id: 'manual-last-layer-text', scramble, timeMs: savedMoves.length * 100, penalty: 'OK', finishedAt: 1,
      reconstruction: { source: 'video', moves: savedMoves },
    });
    const step: Step = { method: 'CFOP', step: 'oll', startMs: 0, endMs: savedMoves.length * 100, recognitionMs: 0, executionMs: savedMoves.length * 100, moveCount: 6, caseName: 'OLL 57' };

    const lines = buildReconLines(record, [], [step], 'lower', savedMoves, false);

    expect(lines[0]!.moves).toBe(`x x' ${OLL_ALGS[56]}`);
  });

  it('covers every catalog OLL and PLL candidate', () => {
    const ollCases = OLL_ALGS.map((alg, i) => {
      const candidate = parseAlg(alg);
      const start = applyMoves(SOLVED, invertAlg(candidate));
      return standardLastLayerMoves('oll', `OLL ${i + 1}`, candidate, start, applyMoves(start, candidate));
    });
    const pllCases = Object.entries(PLL_ALGS).map(([name, alg]) => {
      const candidate = parseAlg(alg!);
      const start = applyMoves(SOLVED, invertAlg(candidate));
      return standardLastLayerMoves('pll', `${name}-perm`, candidate, start, applyMoves(start, candidate));
    });
    expect(ollCases).toHaveLength(57);
    expect(ollCases.every(Boolean)).toBe(true);
    expect(pllCases).toHaveLength(21);
    expect(pllCases.every(Boolean)).toBe(true);
  });
});
