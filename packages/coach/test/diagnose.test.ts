import { describe, expect, it } from 'vitest';
import type { SolveRecord, TimedMove } from '@cube/contracts';
import { parseAlg } from '@cube/engine';
import { diagnose, type SolveAnalysis, type Step, type StepAverage } from '../src/index.js';

/** Moves at a steady pace; `gaps[i]` is extra idle time before move i. */
function timed(alg: string, stepMs = 150, gaps: Record<number, number> = {}): TimedMove[] {
  let t = 0;
  return parseAlg(alg).map((move, i) => {
    t += (i === 0 ? 0 : stepMs) + (gaps[i] ?? 0);
    return { move, startMs: t, endMs: t + 50, confidence: 1 };
  });
}

function step(id: string, moves: TimedMove[], from: number, to: number, extra: Partial<Step> = {}): Step {
  const slice = moves.slice(from, to + 1);
  const prevEnd = from === 0 ? 0 : moves[from - 1]!.endMs;
  const firstStart = slice[0]!.startMs;
  const endMs = slice.at(-1)!.endMs;
  return {
    method: 'CFOP',
    step: id,
    startMs: prevEnd,
    endMs,
    recognitionMs: firstStart - prevEnd,
    executionMs: endMs - firstStart,
    moveCount: slice.filter((m) => !'xyz'.includes(m.move.family)).length,
    ...extra,
  } as Step;
}

function setup(moves: TimedMove[], splits: Step[]) {
  const turns = moves.filter((m) => !'xyz'.includes(m.move.family));
  const total = moves.at(-1)!.endMs;
  const record = { moves } as SolveRecord;
  const execMs = Math.max(1, total - splits.reduce((n, s) => n + s.recognitionMs, 0));
  const analysis = {
    method: 'CFOP',
    splits,
    totalMs: total,
    moveCount: turns.length,
    rotationCount: moves.length - turns.length,
    tps: turns.length / (total / 1000),
    executionTps: turns.length / (execMs / 1000),
    recognitionMs: splits.reduce((n, s) => n + s.recognitionMs, 0),
    pauses: [],
    insights: [],
  } as SolveAnalysis;
  return { record, analysis };
}

const PAIR = "R U R' U' R U R' U'"; // 8
const CROSS = "F R' D2 L B' D R2"; // 7

describe('diagnose', () => {
  it('says nothing stood out for a clean, brisk solve', () => {
    const moves = timed(`${CROSS} ${PAIR} ${PAIR}`);
    const { record, analysis } = setup(moves, [
      step('cross', moves, 0, 6),
      step('f2l-1', moves, 7, 14, { pairNumbers: [1] }),
      step('f2l-2', moves, 15, 22, { pairNumbers: [2] }),
    ]);
    const d = diagnose(record, analysis);
    expect(d.clean).toBe(true);
    expect(d.findings).toEqual([]);
    expect(d.headline).toBe('Nothing stood out: a clean solve');
  });

  it('flags a pause before a step and a pause in the middle of one', () => {
    const moves = timed(`${CROSS} ${PAIR} ${PAIR}`, 150, { 7: 1400, 19: 900 });
    const { record, analysis } = setup(moves, [
      step('cross', moves, 0, 6),
      step('f2l-1', moves, 7, 14, { pairNumbers: [1] }),
      step('f2l-2', moves, 15, 22, { pairNumbers: [2] }),
    ]);
    const d = diagnose(record, analysis);
    const before = d.findings.find((f) => f.kind === 'pause-before-step')!;
    const mid = d.findings.find((f) => f.kind === 'pause-mid-step')!;
    expect(before.id).toMatch(/^pause-before-step:f2l-1@/);
    expect(before.costMs).toBeGreaterThan(1000);
    expect(before.severity).toBe('major');
    expect(before.toMs - before.fromMs).toBeGreaterThan(1400);
    expect(mid.moveFrom).toBe(18);
    expect(mid.costMs).toBeGreaterThan(600);
    expect(d.findings[0]).toBe(before); // ordered by cost
    expect(d.headline).toMatch(/^You lost about \d+\.\d s: a 1\.\d s pause before the 1st pair/);
  });

  it('flags a long cross and a long pair by move count', () => {
    const long = timed(`${CROSS} F R' D2 L B' ${PAIR} ${PAIR} ${PAIR} ${PAIR} U U`);
    const { record, analysis } = setup(long, [
      step('cross', long, 0, 11),
      step('f2l-1', long, 12, 43, { pairNumbers: [1] }), // 32 moves in one pair
      step('f2l-2', long, 44, 45, { pairNumbers: [2] }),
    ]);
    const kinds = diagnose(record, analysis).findings.map((f) => f.kind);
    expect(kinds).toContain('long-cross');
    expect(kinds).toContain('long-pair');
  });

  it('finds an immediately undone turn and a nested cancelled stretch', () => {
    const moves = timed(`${CROSS} R R' ${PAIR} U F L L' F' U' ${PAIR}`);
    const { record, analysis } = setup(moves, [step('cross', moves, 0, 6), step('f2l-1', moves, 7, moves.length - 1)]);
    const found = diagnose(record, analysis).findings.filter((f) => f.kind === 'undone-moves');
    expect(found.length).toBe(1 + 1);
    const small = found.find((f) => f.moveFrom === 7)!;
    expect(small.moveTo).toBe(8);
    expect(small.short).toMatch(/immediately undone/);
    const big = found.find((f) => f.moveFrom! > 8)!;
    expect(big.message).toMatch(/cancel each other out/);
    expect(big.moveTo! - big.moveFrom!).toBe(5);
  });

  it('flags rotations during F2L but not a single one', () => {
    const one = timed(`${CROSS} ${PAIR} y ${PAIR}`);
    const a = setup(one, [step('cross', one, 0, 6), step('f2l-1', one, 7, one.length - 1)]);
    expect(diagnose(a.record, a.analysis).findings.some((f) => f.kind === 'rotations')).toBe(false);
    const two = timed(`${CROSS} ${PAIR} y ${PAIR} y' ${PAIR}`);
    const b = setup(two, [step('cross', two, 0, 6), step('f2l-1', two, 7, two.length - 1)]);
    const rot = diagnose(b.record, b.analysis).findings.find((f) => f.kind === 'rotations')!;
    expect(rot.short).toBe('2 cube rotations');
    expect(rot.message).toMatch(/during F2L/);
  });

  it('compares last-layer moves with the standard algorithm', () => {
    // T-perm is 14 moves; this PLL took 20.
    const tperm = "R U R' U' R' F R2 U' R' U' R U R' F'";
    const moves = timed(`${CROSS} ${PAIR} ${tperm} U U U U U U`);
    const { record, analysis } = setup(moves, [
      step('cross', moves, 0, 6),
      step('f2l-1', moves, 7, 14, { pairNumbers: [1] }),
      step('pll', moves, 15, moves.length - 1, { caseName: 'T-perm' }),
    ]);
    const f = diagnose(record, analysis).findings.find((x) => x.kind === 'll-alg')!;
    expect(f.id).toBe('ll-alg:pll');
    expect(f.message).toMatch(/standard algorithm is 14/);
  });

  it('flags a slow step against the solver average and a low-TPS step', () => {
    const moves = timed(`${CROSS} ${PAIR} ${PAIR}`, 150, {});
    // Stretch the second pair: 8 moves over 3 s.
    const stretched = moves.map((m, i) => (i >= 15 ? { ...m, startMs: m.startMs + (i - 14) * 400, endMs: m.endMs + (i - 14) * 400 } : m));
    const { record, analysis } = setup(stretched, [
      step('cross', stretched, 0, 6),
      step('f2l-1', stretched, 7, 14, { pairNumbers: [1] }),
      step('f2l-2', stretched, 15, 22, { pairNumbers: [2] }),
    ]);
    const averages: StepAverage[] = [{ step: 'f2l-2', label: '2nd pair', meanMs: 1500, meanRecognitionMs: 200, count: 20 }];
    const d = diagnose(record, analysis, averages);
    expect(d.findings.some((f) => f.kind === 'slow-step' && f.id.startsWith('slow-step:f2l-2'))).toBe(true);
    expect(d.findings.some((f) => f.kind === 'low-tps')).toBe(true);
  });

  it('caps findings at five, ranked by cost, with stable ids', () => {
    const gaps: Record<number, number> = {};
    for (let i = 3; i < 40; i += 4) gaps[i] = 600 + i * 20;
    const moves = timed(`${CROSS} ${PAIR} ${PAIR} ${PAIR} ${PAIR} ${PAIR}`, 150, gaps);
    const { record, analysis } = setup(moves, [step('cross', moves, 0, 6), step('f2l-1', moves, 7, moves.length - 1)]);
    const d = diagnose(record, analysis);
    expect(d.findings.length).toBe(5);
    const costs = d.findings.map((f) => f.costMs);
    expect([...costs].sort((a, b) => b - a)).toEqual(costs);
    expect(diagnose(record, analysis).findings.map((f) => f.id)).toEqual(d.findings.map((f) => f.id));
    expect(new Set(d.findings.map((f) => f.id)).size).toBe(5);
  });

  it('does not invent findings without moves', () => {
    const d = diagnose({ moves: [] } as unknown as SolveRecord, { splits: [] } as unknown as SolveAnalysis);
    expect(d.findings).toEqual([]);
    expect(d.headline).toBe('No moves to analyse');
  });
});
