/**
 * Target states for the scramble types, built on the engine's cubie model.
 *
 * Positions follow the engine (Kociemba order): corners 0-3 are the U layer
 * (URF UFL ULB UBR) and 4-7 the D layer (DFR DLF DBL DRB); edges 0-3 are the
 * U layer (UR UF UL UB), 4-7 the D layer (DR DF DL DB) and 8-11 the middle
 * layer (FR FL BL BR). A scramble is the inverse of a solution of the target
 * state, so every property here is a property of the state the scramble reaches
 * from a solved cube.
 */
import { CO, CP, EO, EP, solvedState, type CubieState } from '@cube/engine';

export type Rng = () => number;

const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_, i) => from + i);

export const U_CORNERS = range(0, 4);
export const D_CORNERS = range(4, 8);
export const ALL_CORNERS = range(0, 8);
export const U_EDGES = range(0, 4);
export const D_EDGES = range(4, 8);
export const MIDDLE_EDGES = range(8, 12);
export const ALL_EDGES = range(0, 12);
/** The four F2L slots as [corner position, edge position]: DFR+FR, DLF+FL, DBL+BL, DRB+BR. */
export const SLOTS: readonly (readonly [number, number])[] = [[4, 8], [5, 9], [6, 10], [7, 11]];

export const randInt = (rng: Rng, n: number): number => Math.floor(rng() * n);

export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const parityOf = (perm: readonly number[]): number => {
  const seen = new Set<number>();
  let odd = 0;
  for (const start of perm.keys()) {
    if (seen.has(start)) continue;
    let len = 0;
    for (let i = start; !seen.has(i); i = perm[i]!) {
      seen.add(i);
      len++;
    }
    odd ^= (len - 1) & 1;
  }
  return odd;
};

export interface FreeSpec {
  /** Corner positions whose pieces may be anywhere among themselves; others stay solved. */
  corners: readonly number[];
  edges: readonly number[];
  /** Randomise the free pieces' orientation (default true). */
  twistCorners?: boolean;
  flipEdges?: boolean;
  /** Randomise the free pieces' positions (default true). */
  permuteCorners?: boolean;
  permuteEdges?: boolean;
}

/**
 * A uniformly random legal state in which every piece outside `free` is
 * solved and the free pieces are permuted/oriented among themselves.
 * Legality (twist sum, flip parity, permutation parity) is repaired on the
 * free pieces; throws when that is impossible.
 */
export function randomState(rng: Rng, free: FreeSpec): CubieState {
  const s = solvedState();
  const { corners, edges } = free;
  const permC = free.permuteCorners !== false;
  const permE = free.permuteEdges !== false;
  const place = (offset: number, slots: readonly number[], doPerm: boolean): number[] => {
    const order = doPerm ? shuffle(rng, slots.map((_, i) => i)) : slots.map((_, i) => i);
    slots.forEach((pos, i) => {
      s[offset + pos] = slots[order[i]!]!;
    });
    return order;
  };
  const cOrder = place(CP, corners, permC);
  const eOrder = place(EP, edges, permE);

  if (parityOf(cOrder) !== parityOf(eOrder)) {
    const swap = (offset: number, slots: readonly number[]): void => {
      const a = slots[0]!;
      const b = slots[1]!;
      [s[offset + a], s[offset + b]] = [s[offset + b]!, s[offset + a]!];
    };
    if (permC && corners.length >= 2) {
      swap(CP, corners);
    } else if (permE && edges.length >= 2) {
      swap(EP, edges);
    } else {
      throw new Error('randomState: parity cannot be repaired');
    }
  }

  const orient = (offset: number, slots: readonly number[], mod: number, on: boolean): void => {
    if (!on || slots.length === 0) return;
    let sum = 0;
    slots.slice(0, -1).forEach((pos) => {
      const v = randInt(rng, mod);
      s[offset + pos] = v;
      sum += v;
    });
    s[offset + slots[slots.length - 1]!] = (mod - (sum % mod)) % mod;
  };
  orient(CO, corners, 3, free.twistCorners !== false);
  orient(EO, edges, 2, free.flipEdges !== false);
  return s;
}

/** Corner and edge positions whose piece is in place and correctly oriented. */
export const cornerSolved = (s: CubieState, pos: number): boolean => s[CP + pos] === pos && s[CO + pos] === 0;
export const edgeSolved = (s: CubieState, pos: number): boolean => s[EP + pos] === pos && s[EO + pos] === 0;

export const allCornersSolved = (s: CubieState, ps: readonly number[]): boolean => ps.every((p) => cornerSolved(s, p));
export const allEdgesSolved = (s: CubieState, ps: readonly number[]): boolean => ps.every((p) => edgeSolved(s, p));

const isTrivial = (s: CubieState, free: FreeSpec): boolean =>
  allCornersSolved(s, free.corners) && allEdgesSolved(s, free.edges);

/** randomState, retried until the free pieces are not all solved. */
function nontrivial(rng: Rng, free: FreeSpec): CubieState {
  for (let i = 0; i < 100; i++) {
    const s = randomState(rng, free);
    if (!isTrivial(s, free)) return s;
  }
  throw new Error('randomState: no non-trivial state found');
}

export const LL: FreeSpec = { corners: U_CORNERS, edges: U_EDGES };

/** Target states by type id; each returns the state the scramble must reach. */
export const TARGETS: Record<string, (rng: Rng) => CubieState> = {
  // Last layer: F2L solved, the U layer random.
  ll: (rng) => nontrivial(rng, LL),
  // OLL: pieces in place, orientations random (not all oriented). Permutation solved.
  oll: (rng) => nontrivial(rng, { ...LL, permuteCorners: false, permuteEdges: false }),
  // PLL: LL oriented, 4 corners + 4 edges permuted (any of the 288 legal permutations except solved).
  pll: (rng) => nontrivial(rng, { ...LL, twistCorners: false, flipEdges: false }),
  // COLL: LL edges oriented, corners any permutation and orientation.
  coll: (rng) => nontrivial(rng, { ...LL, flipEdges: false }),
  // Last slot + last layer: cross and three F2L pairs solved.
  lsll: (rng) => {
    const slot = SLOTS[randInt(rng, 4)]!;
    return nontrivial(rng, { corners: [...U_CORNERS, slot[0]], edges: [...U_EDGES, slot[1]] });
  },
  // F2L: last layer solved, everything below random.
  f2l: (rng) => nontrivial(rng, { corners: D_CORNERS, edges: [...D_EDGES, ...MIDDLE_EDGES] }),
  // Cross: the four D edges solved, the rest random.
  cross: (rng) => randomState(rng, { corners: ALL_CORNERS, edges: [...U_EDGES, ...MIDDLE_EDGES] }),
  // XCross: cross plus one random F2L pair (corner and edge) solved.
  xcross: (rng) => {
    const slot = SLOTS[randInt(rng, 4)]!;
    const without = (xs: readonly number[], x: number): number[] => xs.filter((v) => v !== x);
    return randomState(rng, {
      corners: without(ALL_CORNERS, slot[0]),
      edges: without([...U_EDGES, ...MIDDLE_EDGES], slot[1]),
    });
  },
  // EOLine: all edges oriented and DF, DB in place; corners random.
  eoline: (rng) =>
    randomState(rng, { corners: ALL_CORNERS, edges: ALL_EDGES.filter((e) => e !== 5 && e !== 7), flipEdges: false }),
  // Edges only: corners solved, edges random.
  edges: (rng) => nontrivial(rng, { corners: [], edges: ALL_EDGES }),
  // Corners only: edges solved, corners random.
  corners: (rng) => nontrivial(rng, { corners: ALL_CORNERS, edges: [] }),
};
