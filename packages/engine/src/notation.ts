/** WCA notation: parsing, formatting, inversion and simplification. */
import type { Move, MoveAmount, MoveFamily } from '@cube/contracts';
import { MOVE_SPECS } from './geometry.js';

const OUTER = 'URFDLB';
const WIDE = 'urfdlb';
const OTHER = 'MESxyz';

/**
 * Parse an algorithm. Accepts outer turns, wide turns as `Rw` or `r`, slices
 * `M E S`, rotations `x y z`, with suffixes `2`, `'`, `2'` (= `2`).
 * Whitespace and parentheses are ignored. Throws on anything else.
 */
export function parseAlg(alg: string): Move[] {
  const moves: Move[] = [];
  let i = 0;
  const fail = (msg: string): never => {
    throw new Error(`parseAlg: ${msg} at position ${i} in "${alg}"`);
  };
  while (i < alg.length) {
    const ch = alg[i]!;
    if (/\s/.test(ch) || ch === '(' || ch === ')') {
      i++;
      continue;
    }
    if (/[0-9]/.test(ch)) fail(`layer prefix '${ch}' is not supported`);
    let family: MoveFamily;
    if (OUTER.includes(ch)) {
      if (alg[i + 1] === 'w') {
        family = ch.toLowerCase() as MoveFamily;
        i++;
      } else {
        family = ch as MoveFamily;
      }
    } else if (WIDE.includes(ch) || OTHER.includes(ch)) {
      family = ch as MoveFamily;
      if (alg[i + 1] === 'w') {
        i++;
        fail(`'w' cannot follow '${ch}'`);
      }
    } else {
      fail(`unexpected character '${ch}'`);
    }
    i++;
    let amount: MoveAmount = 1;
    if (alg[i] === '2') {
      amount = 2;
      i++;
      if (alg[i] === "'" || alg[i] === '’') i++;
    } else if (alg[i] === "'" || alg[i] === '’') {
      amount = -1;
      i++;
    }
    if (i < alg.length && /[0-9]/.test(alg[i]!)) fail(`unsupported turn amount '${alg[i]}'`);
    moves.push({ family: family!, amount });
  }
  return moves;
}

export function formatMove(m: Move): string {
  const base = WIDE.includes(m.family) ? `${m.family.toUpperCase()}w` : m.family;
  return base + (m.amount === 2 ? '2' : m.amount === -1 ? "'" : '');
}

export function formatAlg(moves: readonly Move[]): string {
  return moves.map(formatMove).join(' ');
}

export function invertMove(m: Move): Move {
  return { family: m.family, amount: m.amount === 2 ? 2 : (-m.amount as MoveAmount) };
}

export function invertAlg(moves: readonly Move[]): Move[] {
  return moves.map(invertMove).reverse();
}

const quarters = (a: MoveAmount) => (a === -1 ? 3 : a);
const toAmount = (q: number): MoveAmount | null => (q === 0 ? null : q === 1 ? 1 : q === 2 ? 2 : -1);

/**
 * Merge or cancel adjacent moves around the same axis, which commute:
 * `R R` -> `R2`, `R R'` -> nothing, `R L R'` -> `L`. Families are kept
 * (`R L'` is not rewritten as a rotation). Merging cascades, so
 * `R U U' R'` -> nothing.
 */
export function simplify(moves: readonly Move[]): Move[] {
  // Stack of axis groups; each group holds per-family quarter counts in first-seen order.
  const groups: { axis: number; turns: Map<MoveFamily, number> }[] = [];
  for (const m of moves) {
    const axis = MOVE_SPECS[m.family].axis;
    let top = groups[groups.length - 1];
    if (!top || top.axis !== axis) {
      top = { axis, turns: new Map() };
      groups.push(top);
    }
    const q = ((top.turns.get(m.family) ?? 0) + quarters(m.amount)) % 4;
    if (q === 0) top.turns.delete(m.family);
    else top.turns.set(m.family, q);
    if (top.turns.size === 0) groups.pop();
  }
  return groups.flatMap((g) =>
    [...g.turns].map(([family, q]) => ({ family, amount: toAmount(q)! })),
  );
}
