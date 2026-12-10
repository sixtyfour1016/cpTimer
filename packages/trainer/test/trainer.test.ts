import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, type SolveRecord } from '@cube/contracts';
import {
  applyMoves,
  classifyOll,
  classifyPll,
  CO,
  CP,
  EO,
  EP,
  formatAlg,
  invertAlg,
  isSolved,
  parseAlg,
  reframe,
  segment,
  solvedState,
  toFacelets,
} from '@cube/engine';
import {
  CASES,
  caseById,
  caseStats,
  casesOf,
  drillDone,
  drillSetup,
  f2lKey,
  F2L_ALGS,
  nextCase,
  observeCases,
  rankWeak,
  rng,
  turnCount,
  type SheetEntry,
  startDrill,
  stateOfAlg,
  stepDrill,
  toOuterMoves,
  type CaseRecord,
  type DrillResult,
} from '../src/index.js';

const solved = (s: Uint8Array, corners: number[], edges: number[]) =>
  corners.every((i) => s[CP + i] === i && s[CO + i] === 0) && edges.every((i) => s[EP + i] === i && s[EO + i] === 0);

describe('case library', () => {
  it('has every F2L, OLL and PLL case once', () => {
    expect(casesOf('f2l')).toHaveLength(41);
    expect(casesOf('oll')).toHaveLength(57);
    expect(casesOf('pll')).toHaveLength(21);
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
  });

  it('every F2L algorithm solves only its pair: the cross and the other slots stay solved', () => {
    for (const alg of F2L_ALGS) {
      const s = stateOfAlg(alg);
      expect(solved(s, [5, 6, 7], [4, 5, 6, 7, 9, 10, 11]), alg).toBe(true);
      expect(f2lKey(s), alg).not.toBe('');
    }
    expect(new Set(F2L_ALGS.map((a) => f2lKey(stateOfAlg(a)))).size).toBe(41);
  });

  it('OLL and PLL ids match the engine classifiers', () => {
    for (const c of casesOf('oll')) expect(`oll-${classifyOll(stateOfAlg(c.alg))}`).toBe(c.id);
    for (const c of casesOf('pll')) expect(`pll-${classifyPll(stateOfAlg(c.alg))}`).toBe(c.id);
  });
});

describe('drills', () => {
  it('rewrites wide turns and slices as outer turns reaching the same state', () => {
    const alg = "r U R' U' M' U R U' r' f R f' E S'";
    const a = reframe(applyMoves(solvedState(), parseAlg(alg)), { U: 'U', F: 'F' })!;
    const b = applyMoves(solvedState(), toOuterMoves(parseAlg(alg)));
    expect(toFacelets(b)).toBe(toFacelets(a));
    expect(toOuterMoves(parseAlg(alg)).every((m) => 'URFDLB'.includes(m.family))).toBe(true);
  });

  it('sets up exactly the case asked for, white cross down, for every case', () => {
    const random = rng(7);
    for (const c of CASES) {
      for (let i = 0; i < 3; i++) {
        const setup = drillSetup(c, random);
        expect(setup.startsWith('z2 ')).toBe(true);
        const state = applyMoves(solvedState(), parseAlg(setup));
        const view = reframe(state, { D: 'U', F: 'F' })!;
        const id =
          c.set === 'f2l'
            ? `f2l-${f2lKey(view)}`
            : c.set === 'oll'
              ? `oll-${classifyOll(view)}`
              : `pll-${classifyPll(view)}`;
        expect(id, `${c.id}: ${setup}`).toBe(c.id);
        expect(drillDone(c.set, state)).toBe(false);
      }
    }
  });

  it('times recognition to the first turn and execution to the goal', () => {
    const T = caseById('pll-T')!;
    let s = startDrill(
      'pll',
      `z2 ${T.alg
        .split(' ')
        .reverse()
        .map((m) => (m.endsWith("'") ? m[0] : `${m}'`))
        .join(' ')}`,
      1000,
    );
    s = stepDrill(s, { family: 'y', amount: 1 }, 1500).state;
    expect(s.phase).toBe('ready');
    s = stepDrill(s, { family: 'y', amount: -1 }, 1600).state;
    let result: DrillResult | null = null;
    parseAlg(T.alg).forEach((m, i) => {
      const t = stepDrill(s, m, 1800 + i * 100);
      s = t.state;
      result = t.result ?? result;
    });
    expect(result).toMatchObject({ recognitionMs: 800, executionMs: 1300, alg: T.alg });
    expect(s.phase).toBe('done');
  });

  it('picks weak cases more often and never repeats one back to back', () => {
    const pool = casesOf('pll').slice(0, 3);
    const random = rng(1);
    const counts = new Map<string, number>();
    let prev: string | undefined;
    for (let i = 0; i < 3000; i++) {
      const c = nextCase(pool, (x) => (x.id === pool[0]!.id ? 5 : 1), random, prev)!;
      expect(c.id).not.toBe(prev);
      counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
      prev = c.id;
    }
    expect(counts.get(pool[0]!.id)!).toBeGreaterThan(counts.get(pool[1]!.id)!);
  });
});

/** A solve from moves at a steady pace, 100 ms apart, with an extra pause (ms) before the given move indices. */
function record(scramble: string, solution: string, pauses: Record<number, number> = {}): SolveRecord {
  const startState = toFacelets(applyMoves(solvedState(), parseAlg(scramble)));
  let t = 0;
  const moves = parseAlg(solution).map((move, i) => {
    t += (pauses[i] ?? 0) + (i ? 100 : 0);
    return { move, startMs: t, endMs: t + 80, confidence: 1 };
  });
  const endState = toFacelets(
    applyMoves(
      applyMoves(solvedState(), parseAlg(scramble)),
      moves.map((m) => m.move),
    ),
  );
  return {
    id: 't',
    source: 'manual',
    scramble,
    startState,
    moves,
    events: { timerStartMs: 0, timerStopMs: moves.at(-1)!.endMs },
    endState,
    solved: isSolved(endState),
  };
}

describe('reading cases from solves', () => {
  it('finds each pair, the OLL and the PLL in a real CFOP solve (Max Park, 6.62)', () => {
    const r = record(
      "D2 L2 U2 B' L' B2 F' U' F' D' L2 U2 F L F' L R F2",
      "z2 D' L' D' R' F R L' y' R U R' U R U' R2 U' R y U' R U R' y U U R U' R' U R' U' R U' R U' R' d R' U' R U R' F R U R U' R2 F' R2 U' R' U R U R' F R U' R' U' R U R' F' R U R' U' R' F R F' U' U'",
    );
    const obs = observeCases(r, segment(r, 'CFOP'));
    expect(obs.filter((o) => o.set === 'f2l')).toHaveLength(4);
    expect(obs.every((o) => caseById(o.caseId))).toBe(true);
    expect(obs.filter((o) => o.set !== 'f2l').map((o) => o.caseId)).toEqual(['oll-55', 'pll-Y']);
    expect(obs.find((o) => o.caseId === 'pll-Y')!.alg).toBe("F R U' R' U' R U R' F' R U R' U' R' F R F'");
  });

  // EOLL (6 moves), then a Sune: the second look starts at move 6.
  const twoLook = "F R U R' U' F' R U R' U R U2 R'";
  const scrambleOf = (solution: string) => formatAlg(invertAlg(parseAlg(solution)));

  it('marks an OLL done in two looks when there is a pause between them', () => {
    const r = record(scrambleOf(twoLook), twoLook, { 6: 600 });
    expect(r.solved).toBe(true);
    const obs = observeCases(r, segment(r, 'CFOP'));
    expect(obs).toHaveLength(1);
    expect(obs[0]).toMatchObject({ set: 'oll', twoLook: true, alg: twoLook });
  });

  it('does not call it two looks when the moves flow through the halfway state', () => {
    const r = record(scrambleOf(twoLook), twoLook);
    expect(observeCases(r, segment(r, 'CFOP'))[0]).toMatchObject({ set: 'oll', twoLook: false });
  });

  it('gives no times and no two-look call for an untimed (archive) solve', () => {
    const r = record(scrambleOf(twoLook), twoLook, { 6: 600 });
    const [obs] = observeCases(r, segment(r, 'CFOP'), { timed: false });
    expect(obs).toMatchObject({ twoLook: false, moveCount: 13 });
    expect(obs!.recognitionMs).toBeNaN();
    expect(obs!.executionMs).toBeNaN();
  });

  it('counts outer turns and leaves out the AUF after a PLL', () => {
    expect(turnCount("M2 U M U2 M' U M2")).toBe(11);
    expect(turnCount("y R U' R U R U R U' R' U' R2")).toBe(11);
    const ua = "R U' R U R U R U' R' U' R2";
    const r = record(scrambleOf(`${ua} U2`), `${ua} U2`);
    const pll = observeCases(r, segment(r, 'CFOP')).find((o) => o.set === 'pll');
    expect(pll).toMatchObject({ caseId: 'pll-Ua', moveCount: 11, alg: ua });
  });
});

describe('weak cases', () => {
  const rec = (caseId: string, recognitionMs: number, extra: Partial<CaseRecord> = {}): CaseRecord => ({
    caseId,
    set: 'pll',
    recognitionMs,
    executionMs: 1000,
    moveCount: 10,
    alg: 'x',
    twoLook: false,
    at: 0,
    source: 'solve',
    ...extra,
  });

  it('ranks slow recognition, two-look solves and not-learned cases, with reasons', () => {
    const stats = caseStats([
      rec('pll-T', 300),
      rec('pll-Ua', 320),
      rec('pll-Ub', 310),
      rec('pll-Na', 1400),
      rec('pll-V', 350, { twoLook: true }),
    ]);
    const sheet = new Map([['pll-E', { caseId: 'pll-E', status: 'not-learned' as const }]]);
    const weak = rankWeak('pll', stats, sheet);
    expect(weak.map((w) => w.caseId)).toEqual(['pll-Na', 'pll-E', 'pll-V']);
    expect(weak[0]!.warnings[0]!.message).toMatch(/^Recognition 1\.40 s; your PLL median is 0\.32 s$/);
    expect(weak[2]!.warnings[0]!.message).toMatch(/two looks 1 of 1/);
  });

  it('flags an algorithm much longer than the standard one', () => {
    const stats = caseStats([rec('pll-T', 300, { moveCount: 22 })]);
    expect(rankWeak('pll', stats, new Map())[0]!.warnings[0]!.message).toMatch(/You turn 22 moves here; a standard alg takes 14/);
  });

  it('leaves out a warning ignored for that case, and keeps it to show', () => {
    const stats = caseStats([rec('pll-T', 300, { moveCount: 22 })]);
    const sheet = new Map<string, SheetEntry>([['pll-T', { caseId: 'pll-T', ignored: ['moves'] }]]);
    expect(rankWeak('pll', stats, sheet)).toEqual([]);
    // A status warning still counts; the ignored one rides along for the UI.
    sheet.set('pll-T', { ...sheet.get('pll-T')!, status: 'learning' });
    const [w] = rankWeak('pll', stats, sheet);
    expect(w!.warnings.map((x) => x.kind)).toEqual(['learning']);
    expect(w!.ignored.map((x) => x.kind)).toEqual(['moves']);
  });
});

it('solved facelets stay the contract default', () => expect(SOLVED_FACELETS).toHaveLength(54));
