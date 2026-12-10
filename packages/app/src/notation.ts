/** How moves are written in the app's text (reconstructions, the virtual cube's move line). */
import type { Move } from '@cube/contracts';

/** Wide turns as lowercase (`r`, the default) or with a w (`Rw`). */
export type WideMoves = 'lower' | 'w';

const WIDE = new Set(['r', 'l', 'u', 'd', 'f', 'b']);

export function moveText(m: Move, wide: WideMoves = 'lower'): string {
  const base = WIDE.has(m.family) && wide === 'w' ? `${m.family.toUpperCase()}w` : m.family;
  return base + (m.amount === 2 ? '2' : m.amount === -1 ? "'" : '');
}

export const algText = (moves: readonly Move[], wide: WideMoves = 'lower') => moves.map((m) => moveText(m, wide)).join(' ');
