/**
 * Last-layer case recognition. Case tables are built from one known
 * algorithm per case: the case is whatever the inverse algorithm produces
 * from solved, normalised for pre-AUF (and, for PLL, the final AUF).
 *
 * All functions take a state recoloured so the cross face is D (see
 * `reframe`) with F2L solved.
 */
import { applyMovesCubie, CO, CP, EO, EP, moveState, multiply, reframe, solvedState, type CubieState } from './cubie.js';
import { invertAlg, parseAlg } from './notation.js';

/** One algorithm per OLL case, index = case number - 1. */
export const OLL_ALGS: readonly string[] = [
  "R U2 R2 F R F' U2 R' F R F'",
  "F R U R' U' F' f R U R' U' f'",
  "f R U R' U' f' U' F R U R' U' F'",
  "f R U R' U' f' U F R U R' U' F'",
  "r' U2 R U R' U r",
  "r U2 R' U' R U' r'",
  "r U R' U R U2 r'",
  "l' U' L U' L' U2 l",
  "R U R' U' R' F R2 U R' U' F'",
  "R U R' U R' F R F' R U2 R'",
  "r U R' U R' F R F' R U2 r'",
  "M' R' U' R U' R' U2 R U' R r'",
  "F U R U' R2 F' R U R U' R'",
  "R' F R U R' F' R F U' F'",
  "l' U' l L' U' L U l' U l",
  "r U r' R U R' U' r U' r'",
  "F R' F' R2 r' U R U' R' U' M'",
  "r U R' U R U2 r2 U' R U' R' U2 r",
  "r' R U R U R' U' M' R' F R F'",
  "r U R' U' M2 U R U' R' U' M'",
  "R U2 R' U' R U R' U' R U' R'",
  "R U2 R2 U' R2 U' R2 U2 R",
  "R2 D' R U2 R' D R U2 R",
  "r U R' U' r' F R F'",
  "F' r U R' U' r' F R",
  "R U2 R' U' R U' R'",
  "R U R' U R U2 R'",
  "r U R' U' r' R U R U' R'",
  "R U R' U' R U' R' F' U' F R U R'",
  "F R' F R2 U' R' U' R U R' F2",
  "R' U' F U R U' R' F' R",
  "L U F' U' L' U L F L'",
  "R U R' U' R' F R F'",
  "R U R2 U' R' F R U R U' F'",
  "R U2 R2 F R F' R U2 R'",
  "L' U' L U' L' U L U L F' L' F",
  "F R' F' R U R U' R'",
  "R U R' U R U' R' U' R' F R F'",
  "L F' L' U' L U F U' L'",
  "R' F R U R' U' F' U R",
  "R U R' U R U2 R' F R U R' U' F'",
  "R' U' R U' R' U2 R F R U R' U' F'",
  "F' U' L' U L F",
  "F U R U' R' F'",
  "F R U R' U' F'",
  "R' U' R' F R F' U R",
  "R' U' R' F R F' R' F R F' U R",
  "F R U R' U' R U R' U' F'",
  "r U' r2 U r2 U r2 U' r",
  "r' U r2 U' r2 U' r2 U r'",
  "F U R U' R' U R U' R' F'",
  "R U R' U R U' B U' B' R'",
  "l' U2 L U L' U' L U L' U l",
  "r U2 R' U' R U R' U' R U' r'",
  "R' F R U R U' R2 F' R2 U' R' U R U R'",
  "r' U' r U' R' U R U' R' U R r' U r",
  "R U R' U' M' U R U' r'",
];

export const PLL_ALGS: Readonly<Record<string, string>> = {
  Aa: "x R' U R' D2 R U' R' D2 R2 x'",
  Ab: "x R2 D2 R U R' D2 R U' R x'",
  E: "x' R U' R' D R U R' D' R U R' D R U' R' D' x",
  F: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R",
  Ga: "R2 U R' U R' U' R U' R2 U' D R' U R D'",
  Gb: "R' U' R U D' R2 U R' U R U' R U' R2 D",
  Gc: "R2 U' R U' R U R' U R2 U D' R U' R' D",
  Gd: "R U R' U' D R2 U' R U' R' U R' U R2 D'",
  H: 'M2 U M2 U2 M2 U M2',
  Ja: "x R2 F R F' R U2 r' U r U2 x'",
  Jb: "R U R' F' R U R' U' R' F R2 U' R'",
  Na: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'",
  Nb: "R' U R U' R' F' U' F R U R' F R' F' R U' R",
  Ra: "R U' R' U' R U R D R' U' R D' R' U2 R'",
  Rb: "R2 F R U R U' R' F' R U2 R' U2 R",
  T: "R U R' U' R' F R2 U' R' U' R U R' F'",
  Ua: 'M2 U M U2 M\' U M2',
  Ub: "M2 U' M U2 M' U' M2",
  V: "R' U R' U' y R' F' R2 U' R' U R' F R F",
  Y: "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  Z: "M' U M2 U M2 U M' U2 M2",
};

const U_STATES = [0, 1, 2, 3].map((k) => applyMovesCubie(solvedState(), Array(k).fill({ family: 'U', amount: 1 })));
const U = moveState({ family: 'U', amount: 1 });

/** The case an algorithm solves, as a D-cross-normalised state. */
export function caseOf(alg: string): CubieState {
  const s = applyMovesCubie(solvedState(), invertAlg(parseAlg(alg)));
  return reframe(s, { D: 'D' })!;
}

/** LL orientation pattern, minimised over pre-AUF. */
export function ollKey(n: CubieState): string {
  let best = '';
  let s = n;
  for (let a = 0; a < 4; a++) {
    let k = '';
    for (let i = 0; i < 4; i++) k += s[CO + i];
    for (let i = 0; i < 4; i++) k += s[EO + i];
    if (a === 0 || k < best) best = k;
    s = multiply(s, U);
  }
  return best;
}

function llPermKey(n: CubieState, corners: boolean, edges: boolean): string {
  let best = '';
  for (let a = 0; a < 4; a++) {
    const right = multiply(n, U_STATES[a]!);
    for (let c = 0; c < 4; c++) {
      const s = multiply(U_STATES[c]!, right);
      let k = '';
      if (corners) for (let i = 0; i < 4; i++) k += s[CP + i];
      if (edges) for (let i = 0; i < 4; i++) k += s[EP + i];
      if (best === '' || k < best) best = k;
    }
  }
  return best;
}

/** LL permutation, minimised over pre-AUF and final AUF. Requires OLL solved. */
export const pllKey = (n: CubieState) => llPermKey(n, true, true);
const cornerKey = (n: CubieState) => llPermKey(n, true, false);

const OLL_TABLE = new Map(OLL_ALGS.map((alg, i) => [ollKey(caseOf(alg)), i + 1]));
const PLL_TABLE = new Map(Object.entries(PLL_ALGS).map(([name, alg]) => [pllKey(caseOf(alg)), name]));

const SOLVED_OLL_KEY = ollKey(solvedState());
const SOLVED_PLL_KEY = pllKey(solvedState());

/** OLL case number 1..57, 0 if already oriented, null if unrecognised. */
export function classifyOll(n: CubieState): number | null {
  const k = ollKey(n);
  if (k === SOLVED_OLL_KEY) return 0;
  return OLL_TABLE.get(k) ?? null;
}

/** PLL name ('T', 'Ua', ...), 'solved' if only an AUF is left, null if unrecognised. */
export function classifyPll(n: CubieState): string | null {
  const k = pllKey(n);
  if (k === SOLVED_PLL_KEY) return 'solved';
  return PLL_TABLE.get(k) ?? null;
}

// Up to AUF there are only two unsolved corner cases: one pair of headlights
// (adjacent swap, which also covers the A-perm 3-cycles) or none (diagonal swap).
const CORNER_CASES: readonly [string, string][] = [
  ['T', 'adjacent swap'],
  ['Y', 'diagonal swap'],
];
const CORNER_TABLE = new Map(CORNER_CASES.map(([pll, name]) => [cornerKey(caseOf(PLL_ALGS[pll]!)), name]));

/** Corner permutation case for 2-look PLL ('adjacent swap', 'diagonal swap', ...). */
export function classifyCornerPerm(n: CubieState): string {
  const k = cornerKey(n);
  if (k === cornerKey(solvedState())) return 'solved';
  return CORNER_TABLE.get(k) ?? 'unknown';
}

/** Edge orientation shape for 2-look OLL: 'dot', 'line', 'L' or 'oriented'. */
export function classifyEdgeOrientation(n: CubieState): string {
  const good = [0, 1, 2, 3].filter((i) => n[EO + i] === 0);
  if (good.length === 4) return 'oriented';
  if (good.length === 0) return 'dot';
  if (good.length === 2) return (good[1]! - good[0]!) === 2 ? 'line' : 'L';
  return 'unknown';
}
