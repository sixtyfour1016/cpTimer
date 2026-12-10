/**
 * Last-layer macros for the decoder. A fast OLL or PLL is often seen in only a few usable
 * frames, too few to decode turn by turn. Once F2L is solved (in any orientation), the whole
 * algorithm (with a pre-AUF) can be one decoder step: the frames only need to show the state
 * after it. Candidates come from the engine's OLL and PLL tables; an OLL candidate must orient
 * the last layer, a PLL candidate must solve the cube up to an AUF.
 */
import type { Move } from '@cube/contracts';
import { applyMoves, invertAlg, OLL_ALGS, parseAlg, PLL_ALGS, ROTATIONS } from '@cube/engine';

export interface Macro {
  /** Fixed-frame moves (rotation into the last-layer view, AUF, algorithm, rotation back). */
  moves: Move[];
  /** As the solver writes it, last layer on top: AUF then the algorithm. */
  shown: Move[];
  facelets: string;
  step: 'oll' | 'pll';
  name: string;
  /** Decoder steps this macro costs (1; kept separate so OLL+PLL candidates can be priced differently). */
  steps: number;
  /**
   * False when the OLL end state is reached only as "table OLL, then a PLL": the solver's real
   * algorithm left it, but no known algorithm does in one go. The decoder gives these a small extra cost,
   * so with no view of the last layer's sides it prefers the solver's own (or the table) algorithm.
   */
  direct: boolean;
}

const U = (k: number): Move[] => (k === 0 ? [] : [{ family: 'U', amount: k === 1 ? 1 : k === 2 ? 2 : -1 }]);
const OLLS = OLL_ALGS.map((a, i) => ({ name: `OLL ${i + 1}`, alg: parseAlg(a) }));
const PLLS = Object.entries(PLL_ALGS).map(([n, a]) => ({ name: `${n} Perm`, alg: parseAlg(a) }));
// Rotations putting each face on top, with the D face the cross face (x2-type duplicates removed by state check).
const VIEWS = ROTATIONS.map((r) => ({ to: r.moves, back: invertAlg(r.moves) }));

/** URFDLB facelet strings: F2L solved with U as the last layer. */
function f2lSolved(f: string): boolean {
  const D = f[31]!;
  for (let i = 27; i < 36; i++) if (f[i] !== D) return false;
  for (const base of [9, 18, 36, 45]) {
    const c = f[base + 4]!;
    for (let i = 3; i < 9; i++) if (f[base + i] !== c) return false;
  }
  return true;
}
const llOriented = (f: string) => { for (let i = 0; i < 9; i++) if (f[i] !== f[4]) return false; return true; };
const solvedUpToAuf = (f: string) => [0, 1, 2, 3].some((k) => { const g = applyMoves(f, U(k)); return f2lSolved(g) && llOriented(g) && [9, 18, 36, 45].every((b) => g[b] === g[b + 4] && g[b + 1] === g[b + 4] && g[b + 2] === g[b + 4]); });

const memos = new WeakMap<readonly Move[][], Map<string, Macro[]>>();
const NONE: Move[][] = [];

/**
 * Macro steps from a fixed-frame state, or none if F2L is not solved or the cube is solved up to AUF.
 * `own`: the solver's own last-layer algorithms (any OLL or PLL), tried before the tables.
 */
export function lastLayerMacros(facelets: string, own: readonly Move[][] = NONE): Macro[] {
  let memo = memos.get(own);
  if (!memo) { memo = new Map(); memos.set(own, memo); }
  const hit = memo.get(facelets);
  if (hit) return hit;
  const out: Macro[] = [];
  const seen = new Set<string>();
  for (const v of VIEWS) {
    const view = applyMoves(facelets, v.to);
    if (!f2lSolved(view) || solvedUpToAuf(view)) continue;
    const oriented = llOriented(view);
    const add = (shown: Move[], name: string, step: 'oll' | 'pll', direct = true, via = '') => {
      const moves = [...v.to, ...shown, ...v.back];
      const fixed = applyMoves(facelets, moves);
      // Algorithms must leave the centres where they were (balanced wide moves and rotations).
      if ([4, 13, 22, 31, 40, 49].some((c) => fixed[c] !== facelets[c])) return;
      // Routes to the same end state through different post-OLL states are different reconstructions
      // (they name different PLLs), so `via` (the post-OLL state) is part of the key.
      if (seen.has(fixed + via)) return;
      seen.add(fixed + via);
      out.push({ moves, shown, facelets: fixed, step, name, steps: 1, direct });
    };
    if (oriented) {
      for (const alg of own) for (let k = 0; k < 4; k++) {
        const shown = [...U(k), ...alg];
        const after = applyMoves(view, shown);
        if (f2lSolved(after) && solvedUpToAuf(after)) add(shown, 'own PLL', 'pll');
      }
      for (const { name, alg } of PLLS) for (let k = 0; k < 4; k++) {
        const shown = [...U(k), ...alg];
        const after = applyMoves(view, shown);
        if (f2lSolved(after) && solvedUpToAuf(after)) add(shown, name, 'pll');
      }
      continue;
    }
    // OLL: which permutation it leaves depends on the solver's algorithm, so every oriented
    // last layer is a candidate: a table OLL, then (if needed) AUF + PLL + AUF to reach it.
    let base: { shown: Move[]; name: string } | null = null;
    for (const { name, alg } of OLLS) {
      for (let k = 0; k < 4 && !base; k++) {
        const shown = [...U(k), ...alg];
        const after = applyMoves(view, shown);
        if (f2lSolved(after) && llOriented(after)) base = { shown, name };
      }
      if (base) break;
    }
    if (!base) continue;
    // The solver's own OLL algorithms first: their end states count as direct, and so does going
    // on from them with a PLL (own or table) to solved in the same step.
    const pllAlgs = [...own, ...PLLS.map((p) => p.alg)];
    for (const alg of own) for (let k = 0; k < 4; k++) {
      const shown = [...U(k), ...alg];
      const after = applyMoves(view, shown);
      if (!(f2lSolved(after) && llOriented(after))) continue;
      for (let b = 0; b < 4; b++) add([...shown, ...U(b)], base.name, 'oll');
      const via = applyMoves(view, shown);
      for (const p of pllAlgs) for (let a = 0; a < 4; a++) {
        const full = [...shown, ...U(a), ...p];
        if (solvedUpToAuf(applyMoves(view, full))) for (let b = 0; b < 4; b++) add([...full, ...U(b)], base.name, 'oll', true, via);
      }
    }
    for (let b = 0; b < 4; b++) add([...base.shown, ...U(b)], base.name, 'oll');
    const baseVia = applyMoves(view, base.shown);
    for (const { alg } of PLLS) for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
      const shown = [...base.shown, ...U(a), ...alg, ...U(b)];
      // Straight to solved: only via the table OLL's own end state (other routes are direct ones above).
      add(shown, base.name, 'oll', false, solvedUpToAuf(applyMoves(view, shown)) ? baseVia : '');
    }
  }
  if (memo.size > 5000) memo.clear();
  memo.set(facelets, out);
  return out;
}
