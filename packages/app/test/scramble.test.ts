import { describe, expect, it } from 'vitest';
import { CO, CP, EO, EP, applyMove, applyMoves, parseAlg, solvedState, type CubieState } from '@cube/engine';
import type { Move } from '@cube/contracts';
import { initialQueue, queueReducer, type QueueAction } from '../src/hooks/scrambleQueue.js';
import { generateScramble, resolveScrambleType, scrambleTypeLabel, scrambleTypesFor } from '../src/scramble/index.js';
import { randomTurns, targetFor } from '../src/scramble/types.js';
import {
  ALL_CORNERS,
  ALL_EDGES,
  D_CORNERS,
  D_EDGES,
  MIDDLE_EDGES,
  SLOTS,
  U_CORNERS,
  U_EDGES,
  allCornersSolved as cs,
  allEdgesSolved as es,
  cornerSolved,
  edgeSolved,
} from '../src/scramble/states.js';
import { DEFAULT_SETTINGS, withDefaults } from '../src/data/settings.js';

/** Small seeded RNG so the targets are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const stateOf = (scramble: string): CubieState => applyMoves(solvedState(), parseAlg(scramble));
const solved = (s: CubieState, c: readonly number[], e: readonly number[]): boolean => cs(s, c) && es(s, e);
const oriented = (s: CubieState, c: readonly number[], e: readonly number[]): boolean =>
  c.every((p) => s[CO + p] === 0) && e.every((p) => s[EO + p] === 0);
const inPlace = (s: CubieState, c: readonly number[], e: readonly number[]): boolean =>
  c.every((p) => s[CP + p] === p) && e.every((p) => s[EP + p] === p);

const MOVES_18: Move[] = ['U', 'D', 'L', 'R', 'F', 'B'].flatMap((f) => parseAlg(`${f} ${f}' ${f}2`));

/** Is there a sequence of at most `depth` turns after which `ok` holds? */
function within(s: CubieState, depth: number, ok: (s: CubieState) => boolean): boolean {
  if (ok(s)) return true;
  if (depth === 0) return false;
  return MOVES_18.some((m) => within(applyMove(s, m), depth - 1, ok));
}

const cross = (s: CubieState): boolean => es(s, D_EDGES);

const PREDICATES: Record<string, (s: CubieState) => boolean> = {
  ll: (s) => solved(s, D_CORNERS, [...D_EDGES, ...MIDDLE_EDGES]),
  oll: (s) => solved(s, D_CORNERS, [...D_EDGES, ...MIDDLE_EDGES]) && inPlace(s, U_CORNERS, U_EDGES) && !oriented(s, U_CORNERS, U_EDGES),
  pll: (s) => solved(s, D_CORNERS, [...D_EDGES, ...MIDDLE_EDGES]) && oriented(s, U_CORNERS, U_EDGES),
  coll: (s) => solved(s, D_CORNERS, [...D_EDGES, ...MIDDLE_EDGES]) && oriented(s, [], U_EDGES),
  lsll: (s) => cross(s) && SLOTS.filter(([c, e]) => cornerSolved(s, c) && edgeSolved(s, e)).length === 3,
  f2l: (s) => solved(s, U_CORNERS, U_EDGES),
  cross,
  xcross: (s) => cross(s) && SLOTS.some(([c, e]) => cornerSolved(s, c) && edgeSolved(s, e)),
  eoline: (s) => oriented(s, [], ALL_EDGES) && inPlace(s, [], [5, 7]),
  edges: (s) => solved(s, ALL_CORNERS, []),
  corners: (s) => solved(s, [], ALL_EDGES),
  easycross: (s) => within(s, 3, cross),
  easyxcross: (s) => within(s, 4, PREDICATES.xcross!),
  moves: () => true,
  ru: () => true,
  ruf: () => true,
};

const TOKEN = /^[URFDLB][2']?$/;

describe('scramble types', () => {
  it('offers wca first, with unique ids, for every 3x3 event; other puzzles only get wca', () => {
    for (const event of ['333', '333oh', '333bf']) {
      const types = scrambleTypesFor(event);
      expect(types[0]!.id).toBe('wca');
      expect(new Set(types.map((t) => t.id)).size).toBe(types.length);
      expect(types.length).toBeGreaterThan(10);
      for (const t of types) {
        expect(t.label && t.group && t.description).toBeTruthy();
        expect(PREDICATES[t.id] ?? t.id === 'wca').toBeTruthy();
      }
    }
    for (const event of ['222', '444', '333fm', 'clock', 'custom-event']) {
      expect(scrambleTypesFor(event).map((t) => t.id)).toEqual(['wca']);
    }
  });

  it('falls back to wca for unknown ids and ids the event does not offer', () => {
    expect(resolveScrambleType('333', 'pll')).toBe('pll');
    expect(resolveScrambleType('333', 'nope')).toBe('wca');
    expect(resolveScrambleType('333', undefined)).toBe('wca');
    expect(resolveScrambleType('222', 'pll')).toBe('wca');
    expect(scrambleTypeLabel('333', 'pll')).toBe('PLL');
    expect(scrambleTypeLabel('333', 'nope')).toBe('WCA');
  });

  for (const type of scrambleTypesFor('333').filter((t) => t.id !== 'wca')) {
    it(`${type.id}: scrambles reach a state with the described property`, async () => {
      const rng = mulberry32(type.id.length * 7919 + 1);
      const scrambles: string[] = [];
      for (let i = 0; i < 10; i++) scrambles.push(await generateScramble('333', type.id, rng));
      for (const sc of scrambles) {
        const tokens = sc.split(' ');
        expect(tokens.every((t) => TOKEN.test(t)), sc).toBe(true);
        expect(tokens.length, sc).toBeGreaterThanOrEqual(8);
        expect(tokens.length, sc).toBeLessThanOrEqual(30);
        expect(PREDICATES[type.id]!(stateOf(sc)), sc).toBe(true);
      }
      expect(new Set(scrambles).size).toBeGreaterThan(1);
    }, 60_000);
  }

  it('the wca type and unknown types give a plausible random-state scramble', async () => {
    for (const id of ['wca', 'nope']) {
      const sc = await generateScramble('333', id);
      const tokens = sc.split(' ');
      expect(tokens.length).toBeGreaterThanOrEqual(15);
      expect(tokens.every((t) => TOKEN.test(t)), sc).toBe(true);
    }
  }, 60_000);

  it('move-sequence types never repeat a face and stay in their generator set', () => {
    const rng = mulberry32(5);
    for (const faces of [['R', 'U'], ['R', 'U', 'F'], ['U', 'D', 'L', 'R', 'F', 'B']]) {
      const turns = randomTurns(rng, faces, 25).split(' ');
      expect(turns).toHaveLength(25);
      turns.forEach((t, i) => {
        expect(faces).toContain(t[0]);
        if (i > 0) expect(t[0]).not.toBe(turns[i - 1]![0]);
      });
    }
  });

  it('constructed targets are legal states (the solver would reject them otherwise)', () => {
    const rng = mulberry32(11);
    for (const id of Object.keys(PREDICATES).filter((i) => !['moves', 'ru', 'ruf'].includes(i))) {
      for (let i = 0; i < 20; i++) {
        const s = targetFor(id, rng)!;
        expect(PREDICATES[id]!(s), id).toBe(true);
        const twist = ALL_CORNERS.reduce((n, p) => n + s[CO + p]!, 0);
        const flip = ALL_EDGES.reduce((n, p) => n + s[EO + p]!, 0);
        expect(twist % 3).toBe(0);
        expect(flip % 2).toBe(0);
      }
    }
  });
});

describe('scramble queue with types', () => {
  const play = (actions: QueueAction[]) => actions.reduce(queueReducer, initialQueue);

  it('a type change resets the queue, so scrambles of the old type are discarded', () => {
    const s = play([
      { type: 'reset' },
      { type: 'requested', count: 4 },
      { type: 'generated', epoch: 1, scramble: 'old A' },
      { type: 'generated', epoch: 1, scramble: 'old B' },
      { type: 'reset' }, // the hook dispatches this when the event or type changes
      { type: 'generated', epoch: 1, scramble: 'old C' },
    ]);
    expect(s.history).toEqual([]);
    expect(s.upcoming).toEqual([]);
    expect(s.epoch).toBe(2);
  });
});

describe('scrambleType setting', () => {
  it('defaults to empty and round-trips through withDefaults', () => {
    expect(DEFAULT_SETTINGS.scrambleType).toEqual({});
    expect(withDefaults(undefined).scrambleType).toEqual({});
    expect(withDefaults({ scrambleType: { '333': 'pll' } }).scrambleType).toEqual({ '333': 'pll' });
    // Settings stored before the field existed still load.
    const { scrambleType: _omit, ...old } = DEFAULT_SETTINGS;
    expect(withDefaults(old).scrambleType).toEqual({});
  });
});
