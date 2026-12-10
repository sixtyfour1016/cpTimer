import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS } from '@cube/contracts';
import {
  applyMove,
  applyMoves,
  fromFacelets,
  isSolved,
  orientationOf,
  parseAlg,
  solvedState,
  statesEqual,
  stripRotations,
  toFacelets,
} from '../src/index.js';
import { faceletPermutation } from '../src/geometry.js';
import { randomMoves, rng } from './helpers.js';

const apply = (alg: string, state = SOLVED_FACELETS) => applyMoves(state, parseAlg(alg));

describe('reference algorithms', () => {
  it("(R U R' U') x6 is the identity", () => {
    expect(apply("R U R' U' ".repeat(6))).toBe(SOLVED_FACELETS);
    expect(apply("R U R' U' ".repeat(3))).not.toBe(SOLVED_FACELETS);
  });

  it('T-perm twice is the identity', () => {
    const t = "R U R' U' R' F R2 U' R' U' R U R' F' ";
    expect(apply(t)).not.toBe(SOLVED_FACELETS);
    expect(apply(t + t)).toBe(SOLVED_FACELETS);
  });

  it('superflip matches its known facelet string', () => {
    // Every edge flipped in place, derived by hand from the net in contracts/cube.ts.
    const superflip =
      'UBULURUFU' + 'RURFRBRDR' + 'FUFLFRFDF' + 'DFDLDRDBD' + 'LULBLFLDL' + 'BUBRBLBDB';
    expect(apply("U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2")).toBe(superflip);
  });

  it('R from solved matches the hand-derived facelets', () => {
    expect(apply('R')).toBe('UUFUUFUUF' + 'RRRRRRRRR' + 'FFDFFDFFD' + 'DDBDDBDDB' + 'LLLLLLLLL' + 'UBBUBBUBB');
  });

  it('every rotation and every other move has period 4', () => {
    for (const f of ['x', 'y', 'z', 'U', 'D', 'R', 'L', 'F', 'B', 'u', 'd', 'r', 'l', 'f', 'b', 'M', 'E', 'S']) {
      let s = SOLVED_FACELETS;
      const seen: string[] = [];
      for (let i = 0; i < 4; i++) {
        s = apply(f, s);
        seen.push(s);
      }
      expect(seen.slice(0, 3)).not.toContain(SOLVED_FACELETS);
      expect(seen[3]).toBe(SOLVED_FACELETS);
    }
  });

  it('slices, wide moves and rotations agree with outer-turn equivalents', () => {
    expect(apply('M')).toBe(apply("R L' x'"));
    expect(apply('E')).toBe(apply("U D' y'"));
    expect(apply('S')).toBe(apply("F' B z"));
    expect(apply('r')).toBe(apply('L x'));
    expect(apply('Rw')).toBe(apply('r'));
    expect(apply('u')).toBe(apply('D y'));
    expect(apply('f')).toBe(apply('B z'));
    expect(apply("l'")).toBe(apply("R' x"));
    expect(apply('d')).toBe(apply("U y'"));
    expect(apply('b')).toBe(apply("F z'"));
  });
});

describe('cubie representation', () => {
  it('agrees with direct facelet permutation on random sequences', () => {
    const rand = rng(1);
    for (let n = 0; n < 200; n++) {
      const moves = randomMoves(rand, 30);
      let facelets = SOLVED_FACELETS;
      for (const m of moves) {
        const q = m.amount === 1 ? 1 : m.amount === 2 ? 2 : 3;
        const src = faceletPermutation(m.family, q);
        facelets = src.map((i) => facelets[i]).join('');
      }
      expect(toFacelets(applyMoves(solvedState(), moves))).toBe(facelets);
    }
  });

  it('fromFacelets(toFacelets(s)) round-trips on 1,000 random states', () => {
    const rand = rng(2);
    for (let n = 0; n < 1000; n++) {
      const s = applyMoves(solvedState(), randomMoves(rand, 25));
      const back = fromFacelets(toFacelets(s));
      expect(statesEqual(back, s)).toBe(true);
    }
  });

  it('applyMove works on both representations', () => {
    const m = parseAlg('R')[0]!;
    expect(toFacelets(applyMove(solvedState(), m))).toBe(applyMove(SOLVED_FACELETS, m));
  });

  it('fromFacelets rejects impossible cubes', () => {
    expect(() => fromFacelets('U'.repeat(54))).toThrow(/centres|corner/);
    expect(() => fromFacelets(SOLVED_FACELETS.slice(1))).toThrow(/54/);
    expect(() => fromFacelets('X' + SOLVED_FACELETS.slice(1))).toThrow(/invalid facelet/);
    // Swap two stickers of one corner: a mirrored (twisted-in-place by reflection) corner.
    const s = SOLVED_FACELETS.split('');
    [s[9], s[20]] = [s[20]!, s[9]!];
    expect(() => fromFacelets(s.join(''))).toThrow(/corner/);
  });
});

describe('orientation and solved checks', () => {
  it('isSolved holds in any whole-cube orientation', () => {
    for (const alg of ['', 'x', 'y2', "z'", "x y z2", "x r' R M'"]) {
      expect(isSolved(apply(alg))).toBe(true);
      expect(isSolved(applyMoves(solvedState(), parseAlg(alg)))).toBe(true);
    }
    expect(isSolved(apply('M'))).toBe(false);
    expect(isSolved(apply('R'))).toBe(false);
    expect(isSolved(applyMoves(solvedState(), parseAlg('x M')))).toBe(false);
  });

  it('orientationOf reports the reference faces now up and front', () => {
    expect(orientationOf(SOLVED_FACELETS)).toEqual({ up: 'U', front: 'F' });
    expect(orientationOf(apply('x'))).toEqual({ up: 'F', front: 'D' });
    expect(orientationOf(applyMoves(solvedState(), parseAlg('y')))).toEqual({ up: 'U', front: 'R' });
    expect(orientationOf(apply('z'))).toEqual({ up: 'L', front: 'F' });
    const all = new Set<string>();
    for (const a of ['', 'x', "x'", 'x2', 'z', "z'"]) {
      for (const b of ['', 'y', "y'", 'y2']) {
        const o = orientationOf(apply(`${a} ${b}`));
        all.add(o.up + o.front);
      }
    }
    expect(all.size).toBe(24);
  });

  it('stripRotations keeps the relative state and drops the net rotation', () => {
    const rand = rng(3);
    for (let n = 0; n < 200; n++) {
      const moves = randomMoves(rand, 20);
      const stripped = stripRotations(moves);
      expect(stripped.some((m) => 'xyz'.includes(m.family))).toBe(false);
      // The original sequence = stripped sequence followed by the net rotation.
      const a = applyMoves(solvedState(), moves);
      const b = applyMoves(solvedState(), stripped);
      const net = moves.filter((m) => 'xyz'.includes(m.family));
      expect(statesEqual(applyMoves(b, net), a)).toBe(true);
    }
    expect(stripRotations(parseAlg('y R'))).toEqual(parseAlg('B'));
    expect(stripRotations(parseAlg('x U M'))).toEqual(parseAlg('F M'));
  });
});
