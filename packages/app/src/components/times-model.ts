/** Pure helpers for the times list: which solves are rendered, in which order. */

/** Rows rendered first, and added each time the end of the list scrolls into view. */
export const WINDOW_STEP = 100;

export interface TimesRange {
  /** Solve indices (0-based, into the chronological array) to render, in display order. */
  indices: number[];
  /** Solves not rendered yet. */
  remaining: number;
}

/**
 * Newest first: the last `shown` solves, newest at the top.
 * Oldest first: the first `shown` solves, solve #1 at the top.
 */
export function visibleIndices(total: number, shown: number, newestFirst: boolean): TimesRange {
  const count = Math.max(0, Math.min(total, Math.floor(shown)));
  const indices: number[] = [];
  if (newestFirst) for (let i = total - 1; i >= total - count; i--) indices.push(i);
  else for (let i = 0; i < count; i++) indices.push(i);
  return { indices, remaining: total - count };
}

/** The rendered-row count after the end of the list scrolled into view: one more step, capped at the total. */
export const growWindow = (total: number, shown: number, step: number = WINDOW_STEP): number =>
  Math.min(total, Math.max(0, shown) + step);
