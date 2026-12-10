/**
 * Algorithms that differ only by whole-cube rotations at the start or end
 * (x, y, z with ' or 2) are the same algorithm: the rotations are how it is
 * held, and a reconstruction records the moves without them. Rotations in
 * the middle change the meaning of later moves, so they are kept.
 */
const ROTATION = /^[xyz](?:2|'|2')?$/;

/** The algorithm without leading and trailing whole-cube rotations, whitespace collapsed. */
export function algKey(alg: string): string {
  const t = alg.trim().split(/\s+/).filter(Boolean);
  let a = 0;
  let b = t.length;
  while (a < b && ROTATION.test(t[a]!)) a++;
  while (b > a && ROTATION.test(t[b - 1]!)) b--;
  return t.slice(a, b).join(' ');
}

/** Whether two algorithms are the same apart from rotations at the ends. */
export const sameAlg = (a: string, b: string): boolean => algKey(a) === algKey(b);
