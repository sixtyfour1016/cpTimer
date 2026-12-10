import { expect, it } from 'vitest';
import { FACES } from '@cube/contracts';
import { CO, CORNER_FACELETS, CP, CT, EDGE_FACELETS, EO, EP, applyMove, parseAlg, solvedState, toFacelets, type CubieState } from '@cube/engine';

/** Pre-optimization conversion: a fresh 54-element string array per state. */
function referenceFacelets(s: CubieState): string {
  const out = new Array<string>(54);
  for (let f = 0; f < 6; f++) {
    for (let k = 0; k < 9; k++) out[f * 9 + k] = FACES[s[CT + f]!]!;
  }
  CORNER_FACELETS.forEach((g, i) => {
    for (let k = 0; k < 3; k++) {
      out[g[(k + s[CO + i]!) % 3]!] = FACES[Math.floor(CORNER_FACELETS[s[CP + i]!]![k]! / 9)]!;
    }
  });
  EDGE_FACELETS.forEach((g, i) => {
    for (let k = 0; k < 2; k++) {
      out[g[(k + s[EO + i]!) % 2]!] = FACES[Math.floor(EDGE_FACELETS[s[EP + i]!]![k]! / 9)]!;
    }
  });
  return out.join('');
}

it('serializes packed facelets identically across 10,001 reachable states', () => {
  const moves = parseAlg("U D R L F B U2 D2 R2 L2 F2 B2 U' D' R' L' F' B' x y z x' y' z' u r f l b d M E S");
  let seed = 73723, state = solvedState();
  const original = toFacelets(state);
  expect(original).toBe(referenceFacelets(state));
  for (let i = 0; i < 10_000; i++) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    state = applyMove(state, moves[seed % moves.length]!);
    const actual = toFacelets(state), expected = referenceFacelets(state);
    if (actual !== expected) throw new Error(`state ${i + 1}: ${actual} !== ${expected}`);
  }
  expect(original).toBe('UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB');
});
