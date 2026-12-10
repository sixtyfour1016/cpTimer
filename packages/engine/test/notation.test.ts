import { describe, expect, it } from 'vitest';
import type { Move } from '@cube/contracts';
import { formatAlg, invertAlg, parseAlg, simplify } from '../src/index.js';
import { randomMoves, rng } from './helpers.js';

const m = (family: Move['family'], amount: Move['amount'] = 1): Move => ({ family, amount });

describe('parseAlg', () => {
  it('parses outer turns with every suffix', () => {
    expect(parseAlg("R U' F2 F2'")).toEqual([m('R'), m('U', -1), m('F', 2), m('F', 2)]);
  });

  it('parses wide moves, slices and rotations', () => {
    expect(parseAlg("Rw r' Uw2 M E' S2 x y' z2 l d b f u")).toEqual([
      m('r'), m('r', -1), m('u', 2), m('M'), m('E', -1), m('S', 2), m('x'), m('y', -1), m('z', 2),
      m('l'), m('d'), m('b'), m('f'), m('u'),
    ]);
  });

  it('ignores whitespace and parentheses, and needs no separators', () => {
    expect(parseAlg("(R U R' U')\n\t(R' F R2)")).toEqual(parseAlg("R U R' U' R' F R2"));
    expect(parseAlg("RUR'U'")).toEqual(parseAlg("R U R' U'"));
    expect(parseAlg('  ')).toEqual([]);
  });

  it('throws a clear error on anything else', () => {
    expect(() => parseAlg('3Rw')).toThrow(/layer prefix '3' is not supported at position 0/);
    expect(() => parseAlg('R3')).toThrow(/unsupported turn amount '3'/);
    expect(() => parseAlg("R U' Q")).toThrow(/unexpected character 'Q' at position 5/);
    expect(() => parseAlg('rw')).toThrow(/'w' cannot follow 'r'/);
    expect(() => parseAlg('R U x6')).toThrow(/turn amount/);
  });
});

describe('formatAlg', () => {
  it('writes WCA notation, wide moves as Rw', () => {
    expect(formatAlg(parseAlg("r' U2 M x"))).toBe("Rw' U2 M x");
  });

  it('parseAlg(formatAlg(m)) round-trips on 1,000 random sequences of every move type', () => {
    const rand = rng(10);
    const seenFamilies = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const moves = randomMoves(rand, 1 + Math.floor(rand() * 40));
      moves.forEach((mv) => seenFamilies.add(mv.family + mv.amount));
      expect(parseAlg(formatAlg(moves))).toEqual(moves);
    }
    expect(seenFamilies.size).toBe(18 * 3);
  });
});

describe('invertAlg', () => {
  it('reverses and inverts', () => {
    expect(formatAlg(invertAlg(parseAlg("R U2 F' x")))).toBe("x' F U2 R'");
  });
});

describe('simplify', () => {
  const s = (alg: string) => formatAlg(simplify(parseAlg(alg)));
  it('merges and cancels moves on the same axis', () => {
    expect(s('R R')).toBe('R2');
    expect(s("R R'")).toBe('');
    expect(s("R L R'")).toBe('L');
    expect(s("R2 R")).toBe("R'");
    expect(s("R U U' R'")).toBe('');
    expect(s("R U U' L")).toBe('R L');
    expect(s("U D U D' y y'")).toBe('U2');
    expect(s("R U R' U'")).toBe("R U R' U'");
    expect(s("M M' r")).toBe('Rw');
  });
});
