import type { Move } from '@cube/contracts';
import { moveText, type WideMoves } from '../notation.js';

const OUTER_FACES = new Set(['U', 'R', 'F', 'D', 'L', 'B']);

/** Compact repeated quarter turns for display only; saved transitions remain untouched. */
export function reconstructionMoveTokens(moves: readonly Move[], wide: WideMoves = 'lower'): string[] {
  const tokens: string[] = [];
  for (let i = 0; i < moves.length; i++) {
    const current = moves[i]!;
    const next = moves[i + 1];
    if (OUTER_FACES.has(current.family) && (current.amount === 1 || current.amount === -1)
      && next?.family === current.family && next.amount === current.amount) {
      tokens.push(`${current.family}2${current.amount === -1 ? "'" : ''}`);
      i++;
    } else {
      tokens.push(moveText(current, wide));
    }
  }
  return tokens;
}
