import { describe, expect, it } from 'vitest';
import {
  addSolve,
  createSession,
  importCsTimer,
  moveSolves,
  removeSolve,
  updateSolve,
  type Solve,
} from '../src/index.js';

const solve = (id: string, finishedAt: number): Solve => ({
  id,
  timeMs: 10_000,
  penalty: 'OK',
  scramble: "R U R'",
  finishedAt,
});

const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};

describe('sessions', () => {
  const base = createSession({ id: 's', name: 'Main', event: '333', createdAt: 0 });

  it('adds, updates and removes without mutating', () => {
    const one = addSolve(base, solve('a', 1));
    const edited = updateSolve(one, 'a', { penalty: '+2', comment: 'pop' });
    expect(base.solves).toEqual([]);
    expect(one.solves[0]?.penalty).toBe('OK');
    expect(edited.solves[0]).toMatchObject({ id: 'a', penalty: '+2', comment: 'pop' });
    expect(removeSolve(edited, 'a').solves).toEqual([]);
  });

  it('keeps the same object for unknown ids', () => {
    const one = addSolve(base, solve('a', 1));
    expect(updateSolve(one, 'zzz', { penalty: 'DNF' })).toBe(one);
    expect(removeSolve(one, 'zzz')).toBe(one);
  });

  it('does not let a patch change the id', () => {
    const one = addSolve(base, solve('a', 1));
    expect(updateSolve(one, 'a', { id: 'b' } as never).solves[0]?.id).toBe('a');
  });

  it('moves solves keeping the target chronological', () => {
    const from = { ...base, solves: [solve('a', 1), solve('b', 3)] };
    const to = { ...base, id: 't', solves: [solve('c', 2)] };
    const [f, t] = moveSolves(from, to, new Set(['b', 'a']));
    expect(f.solves).toEqual([]);
    expect(t.solves.map((s) => s.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('csTimer import', () => {
  const exportText = JSON.stringify({
    session1: [
      [[0, 9_870], "R U R' U'", '', 1_700_000_000],
      [[2000, 11_230], 'F2 B2', 'lockup', 1_700_000_060],
      [[-1, 13_000], 'L D', '', 1_700_000_120],
    ],
    session2: [[[0, 3_210, 1_000], 'R U', '', 1_700_000_200], [[0, -5], 'bad', '', 1_700_000_300], 'garbage'],
    session10: [],
    properties: {
      sessionData: JSON.stringify({
        1: { name: 'Main', opt: {} },
        2: { name: 2, opt: { scrType: '222so' } },
        10: { name: 'Trainer', opt: { scrType: 'pll' } },
      }),
    },
  });

  it('reads sessions, penalties, comments and timestamps', () => {
    const { sessions, skipped } = importCsTimer(exportText, counter());
    expect(sessions.map((s) => [s.name, s.event, s.solves.length])).toEqual([
      ['Main', '333', 3],
      ['2', '222', 1],
      ['Trainer', 'cstimer:pll', 0],
    ]);
    expect(sessions[0]!.solves).toEqual([
      { id: 'id2', timeMs: 9_870, penalty: 'OK', scramble: "R U R' U'", finishedAt: 1_700_000_000_000 },
      { id: 'id3', timeMs: 11_230, penalty: '+2', scramble: 'F2 B2', finishedAt: 1_700_000_060_000, comment: 'lockup' },
      { id: 'id4', timeMs: 13_000, penalty: 'DNF', scramble: 'L D', finishedAt: 1_700_000_120_000 },
    ]);
    expect(skipped).toEqual([
      { session: '2', index: 1, reason: 'invalid time' },
      { session: '2', index: 2, reason: 'not an array' },
    ]);
  });

  it('accepts sessionData as an object and missing properties', () => {
    const text = JSON.stringify({ session1: [], properties: { sessionData: { 1: { name: 'X' } } } });
    expect(importCsTimer(text, counter()).sessions[0]?.name).toBe('X');
    expect(importCsTimer(JSON.stringify({ session1: [] }), counter()).sessions[0]?.name).toBe('1');
  });

  it('rejects files that are not csTimer exports', () => {
    expect(() => importCsTimer('[]', counter())).toThrow(/expected a JSON object/);
    expect(() => importCsTimer('{"a":1}', counter())).toThrow(/no sessions/);
  });
});
