import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, parseAlg, ROTATIONS } from '@cube/engine';

/**
 * A state up to whole-cube orientation: the smallest of its 24 rotated facelet strings.
 * (Recolouring by centres missed states reached through a rotation such as a leading x2.)
 */
export const canon = (facelets: string) => {
  let best = facelets;
  for (const r of ROTATIONS) {
    const f = applyMoves(facelets, r.moves);
    if (f < best) best = f;
  }
  return best;
};

/**
 * How many of the reconstruction's intermediate states (up to orientation, in
 * order) the decoded state path visits: longest common subsequence.
 */
export function stateLcs(scramble: string, solution: string, decoded: string[]): { matched: number; total: number } {
  const truth = [applyMoves(SOLVED_FACELETS, parseAlg(scramble))];
  for (const m of parseAlg(solution)) truth.push(applyMoves(truth[truth.length - 1]!, [m]));
  const a = truth.map(canon).filter((s, i, arr) => i === 0 || s !== arr[i - 1]);
  const b = decoded.map(canon);
  const dp = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) dp[i]![j] = a[i - 1] === b[j - 1] ? dp[i - 1]![j - 1]! + 1 : Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
  return { matched: dp[a.length]![b.length]!, total: a.length };
}
