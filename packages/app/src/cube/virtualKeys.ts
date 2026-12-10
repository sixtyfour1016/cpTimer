/**
 * Keyboard layout for the virtual cube: the csTimer / qqTimer layout most
 * cubers already know. Right hand turns R, U, F and x; left hand L, D, B.
 */
import type { Move, MoveFamily } from '@cube/contracts';

const LAYOUT: Record<string, string> = {
  i: 'R',
  k: "R'",
  j: 'U',
  f: "U'",
  h: 'F',
  g: "F'",
  d: 'L',
  e: "L'",
  s: 'D',
  l: "D'",
  w: 'B',
  o: "B'",
  u: 'r',
  m: "r'",
  v: 'l',
  r: "l'",
  ',': "u'",
  c: 'u',
  z: 'd',
  '/': "d'",
  '5': "M'",
  '6': "M'",
  x: 'M',
  '.': 'M',
  t: 'x',
  y: 'x',
  b: "x'",
  n: "x'",
  ';': 'y',
  a: "y'",
  p: 'z',
  q: "z'",
};

/** The move a key press makes, or null if the key is not part of the layout. */
export function keyToMove(key: string): Move | null {
  const text = LAYOUT[key.toLowerCase()];
  if (!text) return null;
  return { family: text[0] as MoveFamily, amount: text.endsWith("'") ? -1 : 1 };
}

/** The layout grouped for the on-screen key guide. */
export const KEY_GUIDE: ReadonlyArray<readonly [string, string]> = [
  ['I / K', "R / R'"],
  ['J / F', "U / U'"],
  ['H / G', "F / F'"],
  ['D / E', "L / L'"],
  ['S / L', "D / D'"],
  ['W / O', "B / B'"],
  ['T / B', "x / x'"],
  ['; / A', "y / y'"],
  ['P / Q', "z / z'"],
  ['U / M', "r / r'"],
  ['5 / X', "M' / M"],
];
