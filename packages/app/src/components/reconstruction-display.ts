import type { Move } from '@cube/contracts';
import { applyMoves, isRotation, OLL_ALGS, parseAlg, PLL_ALGS } from '@cube/engine';
import { moveText, type WideMoves } from '../notation.js';

/**
 * Count each notation turn once (including half, wide and slice turns); x/y/z regrips are free.
 * Return the catalog spelling only when that count and the exact saved step endpoint both match.
 */
export function standardLastLayerMoves(
  step: 'oll' | 'pll',
  caseName: string | undefined,
  observed: readonly Move[],
  startState: string,
  endState: string,
): Move[] | undefined {
  const caseId = (caseName ?? '').replace(/^(?:OLL|PLL)\s*/, '').replace(/-perm$/, '').trim();
  const algorithm = step === 'oll'
    ? /^\d+$/.test(caseId) ? OLL_ALGS[Number(caseId) - 1] : undefined
    : PLL_ALGS[caseId];
  if (!algorithm) return undefined;
  try {
    const candidate = parseAlg(algorithm);
    const turns = (moves: readonly Move[]) => moves.filter((move) => !isRotation(move)).length;
    if (turns(observed) !== turns(candidate)) return undefined;
    return applyMoves(startState, candidate) === endState ? candidate : undefined;
  } catch {
    return undefined;
  }
}

const OUTER_FACES = new Set(['U', 'R', 'F', 'D', 'L', 'B']);

/** Compact repeated quarter turns for display only; saved transitions remain untouched. */
export function reconstructionMoveTokens(moves: readonly Move[], wide: WideMoves = 'lower', compact = true): string[] {
  if (!compact) return moves.map((move) => moveText(move, wide));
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
