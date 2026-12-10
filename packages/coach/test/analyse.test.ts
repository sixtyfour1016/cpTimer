import { describe, expect, it } from 'vitest';
import type { TimedMove } from '@cube/contracts';
import { parseAlg } from '@cube/engine';
import type { Solve } from '@cube/timer';
import type { StepSplit } from '@cube/contracts';
import { analyse, crossColour, mergeFree, stepAverages, stepCase, stepLabel, toSolveRecord } from '../src/index.js';

// Solving a scramble by its inverse is not CFOP, but it is a valid solve that
// ends solved, so the measurements (moves, TPS, pauses) are exact to check.
const SCRAMBLE = "D' F2 R2 B2 U' R2 U B2 L2 D' R' B' L U' F' U2 R B' D2";

/** Moves at a steady pace with optional pauses before given move indexes. */
function timed(alg: string, stepMs: number, pauses: Record<number, number> = {}): TimedMove[] {
  let t = 0;
  return parseAlg(alg).map((move, i) => {
    t += (i === 0 ? 0 : stepMs) + (pauses[i] ?? 0);
    return { move, startMs: t, endMs: t, confidence: 1 };
  });
}

function solveOf(alg: string, moves: TimedMove[]): Solve & { reconstruction: { source: 'virtual'; moves: TimedMove[] } } {
  return {
    id: 'x',
    scramble: alg,
    timeMs: moves.at(-1)!.endMs,
    penalty: 'OK',
    finishedAt: 0,
    reconstruction: { source: 'virtual', moves },
  };
}

const inverse = (alg: string) =>
  parseAlg(alg)
    .reverse()
    .map((m) => m.family + (m.amount === 2 ? '2' : m.amount === 1 ? "'" : ''))
    .join(' ');

describe('analyse', () => {
  it('builds a solved record and measures moves, TPS and pauses', () => {
    const moves = timed(inverse(SCRAMBLE), 200, { 5: 900, 12: 600 });
    const record = toSolveRecord(solveOf(SCRAMBLE, moves));
    expect(record.solved).toBe(true);
    const a = analyse(record);
    expect(a.moveCount).toBe(19);
    expect(a.totalMs).toBe(moves.at(-1)!.endMs);
    expect(a.tps).toBeCloseTo(19 / (a.totalMs / 1000));
    expect(a.pauses.map((p) => p.durationMs)).toEqual([1100, 800]);
    // Splits cover the solve end to end and end in a solved cube.
    expect(a.splits.length).toBeGreaterThan(0);
    expect(a.splits.at(-1)!.endMs).toBe(a.totalMs);
  });

  it('flags a long pause share and rotations', () => {
    const alg = `y y y y y ${inverse(SCRAMBLE)}`;
    const moves = timed(alg, 150, { 6: 3000, 10: 3000 });
    const a = analyse(toSolveRecord(solveOf(SCRAMBLE, moves.slice(0))));
    // The first y is stamped at 0 (inspection), so it is not part of the solve.
    expect(a.rotationCount).toBe(4);
    const titles = a.insights.map((i) => i.title);
    expect(titles.some((t) => t.startsWith('Pauses cost'))).toBe(true);
    expect(titles).toContain("4 cube rotations");
  });

  it('handles a solve with no moves', () => {
    const a = analyse({
      id: 'e',
      source: 'manual',
      scramble: '',
      startState: 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB',
      moves: [],
      events: {},
      endState: 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB',
      solved: true,
    });
    expect(a.moveCount).toBe(0);
    expect(a.insights).toEqual([]);
  });
});

describe('labels and averages', () => {
  it('names steps and cross colours', () => {
    expect(stepLabel({ step: 'f2l-3' })).toBe('3rd pair');
    expect(stepLabel({ step: 'pll' })).toBe('PLL');
    expect(crossColour('D')).toBe('yellow');
    expect(crossColour(undefined)).toBeUndefined();
  });

  it('averages steps across solves in solve order', () => {
    const mk = (cross: number, pll: number) =>
      ({
        splits: [
          { method: 'CFOP', step: 'cross', startMs: 0, endMs: cross, recognitionMs: 100, executionMs: cross - 100, moveCount: 7 },
          { method: 'CFOP', step: 'pll', startMs: cross, endMs: cross + pll, recognitionMs: 300, executionMs: pll - 300, moveCount: 14 },
        ],
      }) as never;
    const avg = stepAverages([mk(2000, 1500), mk(1000, 2500)]);
    expect(avg.map((s) => [s.label, s.meanMs, s.count])).toEqual([
      ['Cross', 1500, 2],
      ['PLL', 2000, 2],
    ]);
  });
});

const TAIL = "F R U R' U' F' U R U R' U' R' F R2 U' R' U' R U R' F'";
const realSteps = (sol: string) => {
  const inv = inverse(sol);
  const moves: TimedMove[] = parseAlg(sol).map((move, i) => ({ move, startMs: i * 200, endMs: i * 200 + 100, confidence: 1 }));
  const record = toSolveRecord(solveOf(inv, moves));
  expect(record.solved).toBe(true);
  return analyse(record).splits;
};

describe('extended crosses and multislots', () => {
  it('turns a cross that also solves pairs into one xxxcross step', () => {
    const steps = realSteps(`R' D R ${TAIL}`);
    expect(steps.map((s) => s.step)).toEqual(['xxxcross', 'f2l-4', 'oll', 'pll']);
    expect(steps[0]!.slots).toHaveLength(3);
    expect(steps[0]!.moveCount).toBe(3);
    expect(stepLabel(steps[0]!)).toBe('XXXCross');
    expect(stepCase(steps[0]!)).toBe('yellow');
    expect(stepLabel(steps[1]!)).toBe('4th pair');
  });

  it('merges a pair solved by the previous pair\'s moves (multislot) and keeps its timing', () => {
    const steps = realSteps(
      `R U' R' U R U R' D' R U R' D F R U R' U' F' U R U R' U' R' F R2 U' R' U' R U R' F'`,
    );
    expect(steps.map((s) => s.step)).toEqual(['xxcross', 'f2l-3', 'oll', 'pll']);
    const multi = steps[1]!;
    expect(multi.pairNumbers).toEqual([3, 4]);
    expect(multi.slots).toHaveLength(2);
    expect(multi.moveCount).toBeGreaterThan(0);
    expect(stepLabel(multi)).toBe('3rd + 4th pair');
    expect(stepCase(multi)).toBe(multi.slots!.join(' + '));
    expect(stepCase(multi)).toContain(' + ');
  });

  const split = (step: string, moveCount: number, caseName?: string, startMs = 0, endMs = 1000): StepSplit => ({
    method: 'CFOP', step, startMs, endMs, recognitionMs: 100, executionMs: endMs - startMs - 100, moveCount,
    ...(caseName !== undefined ? { caseName } : {}),
  });

  it('merges zero-move pairs after the cross into xcross / xxcross, keeping the cross timing', () => {
    const one = mergeFree([split('cross', 6, 'U', 0, 1500), split('f2l-1', 0, 'BR', 1500, 1500), split('f2l-2', 7, 'FR', 1500, 3000)]);
    expect(one.map((s) => s.step)).toEqual(['xcross', 'f2l-2']);
    expect(one[0]).toMatchObject({ slots: ['BR'], startMs: 0, endMs: 1500, moveCount: 6, caseName: 'U' });
    expect(stepLabel(one[0]!)).toBe('XCross');
    expect(stepCase(one[0]!)).toBe('white');
    expect(stepLabel(one[1]!)).toBe('2nd pair');

    const two = mergeFree([split('cross', 6, 'D'), split('f2l-1', 0, 'BR'), split('f2l-2', 0, 'FL'), split('f2l-3', 5, 'FR')]);
    expect(two.map((s) => s.step)).toEqual(['xxcross', 'f2l-3']);
    expect(two[0]!.slots).toEqual(['BR', 'FL']);
    expect(stepLabel(two[0]!)).toBe('XXCross');
  });

  it('labels steps and gives case tags that never repeat the label', () => {
    expect(stepLabel({ step: 'f2l-1' })).toBe('1st pair');
    expect(stepLabel({ step: 'f2l-2' })).toBe('2nd pair');
    expect(stepLabel({ step: 'f2l-4' })).toBe('4th pair');
    for (const [step, label] of [['eoll', 'EOLL'], ['ocll', 'OCLL'], ['cpll', 'CPLL'], ['epll', 'EPLL'], ['auf', 'AUF'], ['xcross', 'XCross']] as const) {
      expect(stepLabel({ step })).toBe(label);
    }
    const tag = (step: string, caseName?: string) => stepCase({ ...split(step, 3, caseName) });
    expect(tag('oll', 'OLL 41')).toBe('41');
    expect(tag('pll', 'Ja-perm')).toBe('Ja');
    expect(tag('pll', 'T-perm')).toBe('T');
    expect(tag('auf', 'U2')).toBe('U2');
    expect(tag('auf', '')).toBeUndefined();
    expect(tag('cross', 'U')).toBe('white');
    expect(tag('f2l-2', 'FR')).toBe('FR');
  });
});
