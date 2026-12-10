/**
 * Fast internal cube representation: cubie permutation and orientation
 * arrays packed into one Uint8Array, plus centres (which move under slices
 * and rotations, so the whole-cube orientation is part of the state).
 *
 * Layout (positions in Kociemba order, see geometry.ts):
 *   [0, 8)   cp: corner piece at each corner position
 *   [8, 16)  co: corner twist, 0..2 (which facelet of the position shows the piece's U/D sticker)
 *   [16, 28) ep: edge piece at each edge position
 *   [28, 40) eo: edge flip, 0..1 (Kociemba convention: F and B quarter turns flip)
 *   [40, 46) ct: face index (FACES order) of the centre at each face position
 */
import { FACES, type Face, type FaceletString, type Move, type MoveAmount, type MoveFamily } from '@cube/contracts';
import { CORNER_FACELETS, EDGE_FACELETS, faceletPermutation } from './geometry.js';

export type CubieState = Uint8Array;

export const CP = 0;
export const CO = 8;
export const EP = 16;
export const EO = 28;
export const CT = 40;
export const STATE_LENGTH = 46;

export const FAMILIES: readonly MoveFamily[] = [
  'U', 'D', 'R', 'L', 'F', 'B', 'u', 'd', 'r', 'l', 'f', 'b', 'M', 'E', 'S', 'x', 'y', 'z',
];
export const AMOUNTS: readonly MoveAmount[] = [1, 2, -1];

const FAMILY_INDEX = Object.fromEntries(FAMILIES.map((f, i) => [f, i])) as Record<MoveFamily, number>;
const FACE_INDEX = Object.fromEntries(FACES.map((f, i) => [f, i])) as Record<Face, number>;

export function solvedState(): CubieState {
  const s = new Uint8Array(STATE_LENGTH);
  for (let i = 0; i < 8; i++) s[CP + i] = i;
  for (let i = 0; i < 12; i++) s[EP + i] = i;
  for (let i = 0; i < 6; i++) s[CT + i] = i;
  return s;
}

/** a then b: the state reached by applying permutation b to state a. */
export function multiply(a: CubieState, b: CubieState): CubieState {
  const r = new Uint8Array(STATE_LENGTH);
  multiplyInto(a, b, r);
  return r;
}

function multiplyInto(a: CubieState, b: CubieState, r: CubieState): void {
  for (let i = 0; i < 8; i++) {
    const p = b[CP + i]!;
    r[CP + i] = a[CP + p]!;
    r[CO + i] = (a[CO + p]! + b[CO + i]!) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const p = b[EP + i]!;
    r[EP + i] = a[EP + p]!;
    r[EO + i] = a[EO + p]! ^ b[EO + i]!;
  }
  for (let i = 0; i < 6; i++) r[CT + i] = a[CT + b[CT + i]!]!;
}

export function invertState(a: CubieState): CubieState {
  const r = new Uint8Array(STATE_LENGTH);
  for (let i = 0; i < 8; i++) {
    const p = a[CP + i]!;
    r[CP + p] = i;
    r[CO + p] = (3 - a[CO + i]!) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const p = a[EP + i]!;
    r[EP + p] = i;
    r[EO + p] = a[EO + i]!;
  }
  for (let i = 0; i < 6; i++) r[CT + a[CT + i]!] = i;
  return r;
}

export function statesEqual(a: CubieState, b: CubieState): boolean {
  for (let i = 0; i < STATE_LENGTH; i++) if (a[i] !== b[i]) return false;
  return true;
}

// Sticker id -> (piece, index within piece) lookups.
const STICKER_CORNER = new Map<number, [number, number]>();
CORNER_FACELETS.forEach((fs, p) => fs.forEach((f, k) => STICKER_CORNER.set(f, [p, k])));
const STICKER_EDGE = new Map<number, [number, number]>();
EDGE_FACELETS.forEach((fs, p) => fs.forEach((f, k) => STICKER_EDGE.set(f, [p, k])));

/** Cubie state of a facelet permutation (src[j] = facelet that lands on j). */
function stateFromPermutation(src: readonly number[]): CubieState {
  const s = new Uint8Array(STATE_LENGTH);
  CORNER_FACELETS.forEach((fs, i) => {
    const [p, k] = STICKER_CORNER.get(src[fs[0]]!)!;
    s[CP + i] = p;
    s[CO + i] = (3 - k) % 3;
  });
  EDGE_FACELETS.forEach((fs, i) => {
    const [p, k] = STICKER_EDGE.get(src[fs[0]]!)!;
    s[EP + i] = p;
    s[EO + i] = k;
  });
  for (let f = 0; f < 6; f++) s[CT + f] = Math.floor(src[f * 9 + 4]! / 9);
  return s;
}

/** MOVE_TABLES[familyIndex * 3 + amountIndex], amountIndex from AMOUNTS. */
const MOVE_TABLES: readonly CubieState[] = FAMILIES.flatMap((family) => {
  const q = stateFromPermutation(faceletPermutation(family, 1));
  const h = multiply(q, q);
  return [q, h, multiply(h, q)];
});

export function moveIndex(move: Move): number {
  const f = FAMILY_INDEX[move.family];
  if (f === undefined) throw new Error(`Unknown move family: ${String(move.family)}`);
  const a = move.amount === 1 ? 0 : move.amount === 2 ? 1 : move.amount === -1 ? 2 : -1;
  if (a < 0) throw new Error(`Unknown move amount: ${String(move.amount)}`);
  return f * 3 + a;
}

/** The permutation of a single move, as a state (= solved state after the move). */
export function moveState(move: Move): CubieState {
  return MOVE_TABLES[moveIndex(move)]!.slice();
}

/** Apply one move to a cubie state, returning a new state. */
export function applyMoveCubie(state: CubieState, move: Move): CubieState {
  const r = new Uint8Array(STATE_LENGTH);
  multiplyInto(state, MOVE_TABLES[moveIndex(move)]!, r);
  return r;
}

/** Allocation-free variant for hot loops: writes state + move into `out` (must not alias `state`). */
export function applyMoveInto(state: CubieState, move: Move, out: CubieState): CubieState {
  multiplyInto(state, MOVE_TABLES[moveIndex(move)]!, out);
  return out;
}

export function applyMovesCubie(state: CubieState, moves: readonly Move[]): CubieState {
  let a = state.slice();
  let b = new Uint8Array(STATE_LENGTH);
  for (const m of moves) {
    multiplyInto(a, MOVE_TABLES[moveIndex(m)]!, b);
    [a, b] = [b, a];
  }
  return a;
}

// ---------------------------------------------------------------- facelets

// A pose is always 54 ASCII face letters. Reuse the backing bytes: the
// decoder scans a batch synchronously and returns an independent string.
const FACE_ASCII = Uint8Array.from(FACES, (f) => f.charCodeAt(0));
const FACELET_INDICES = Uint8Array.from({ length: 54 }, (_, i) => FACE_ASCII[(i / 9) | 0]!);
const CORNER_COLOURS = CORNER_FACELETS.map((piece) => piece.map((f) => FACELET_INDICES[f]!));
const EDGE_COLOURS = EDGE_FACELETS.map((piece) => piece.map((f) => FACELET_INDICES[f]!));
const FACELET_BYTES = new Uint8Array(54);
const FACELET_TEXT = new TextDecoder();

export function toFacelets(state: CubieState): FaceletString {
  for (let f = 0; f < 6; f++) FACELET_BYTES[9 * f + 4] = FACE_ASCII[state[CT + f]!]!;
  for (let i = 0; i < 8; i++) {
    const places = CORNER_FACELETS[i]!, colours = CORNER_COLOURS[state[CP + i]!]!;
    const o = state[CO + i]!;
    FACELET_BYTES[places[o]!] = colours[0]!;
    FACELET_BYTES[places[o === 2 ? 0 : o + 1]!] = colours[1]!;
    FACELET_BYTES[places[o === 0 ? 2 : o - 1]!] = colours[2]!;
  }
  for (let i = 0; i < 12; i++) {
    const places = EDGE_FACELETS[i]!, colours = EDGE_COLOURS[state[EP + i]!]!;
    const o = state[EO + i]!;
    FACELET_BYTES[places[o]!] = colours[0]!;
    FACELET_BYTES[places[1 - o]!] = colours[1]!;
  }
  return FACELET_TEXT.decode(FACELET_BYTES);
}

const pieceKey = (faces: readonly number[]) => [...faces].sort().join('');
const CORNER_BY_COLOURS = new Map(CORNER_FACELETS.map((fs, p) => [pieceKey(fs.map((f) => Math.floor(f / 9))), p]));
const EDGE_BY_COLOURS = new Map(EDGE_FACELETS.map((fs, p) => [pieceKey(fs.map((f) => Math.floor(f / 9))), p]));

/** Parse a facelet string. Throws if it is not a physically assemblable cube. */
export function fromFacelets(facelets: FaceletString): CubieState {
  if (facelets.length !== 54) throw new Error(`fromFacelets: expected 54 facelets, got ${facelets.length}`);
  const col = Array.from(facelets, (ch, i) => {
    const v = FACE_INDEX[ch as Face];
    if (v === undefined) throw new Error(`fromFacelets: invalid facelet '${ch}' at index ${i}`);
    return v;
  });
  const s = new Uint8Array(STATE_LENGTH);
  for (let f = 0; f < 6; f++) s[CT + f] = col[f * 9 + 4]!;
  if (!ROTATION_CENTRES.has(Array.from(s.subarray(CT, CT + 6)).join(''))) {
    throw new Error('fromFacelets: centres are not a valid cube orientation');
  }
  const seenC = new Set<number>();
  CORNER_FACELETS.forEach((fs, i) => {
    const c = fs.map((f) => col[f]!);
    const p = CORNER_BY_COLOURS.get(pieceKey(c));
    if (p === undefined || seenC.has(p)) throw new Error(`fromFacelets: invalid corner at position ${i}`);
    seenC.add(p);
    const home = CORNER_FACELETS[p]!.map((f) => Math.floor(f / 9));
    const o = c.indexOf(home[0]!);
    if (c[(1 + o) % 3] !== home[1]) throw new Error(`fromFacelets: mirrored corner at position ${i}`);
    s[CP + i] = p;
    s[CO + i] = o;
  });
  const seenE = new Set<number>();
  EDGE_FACELETS.forEach((fs, i) => {
    const c = fs.map((f) => col[f]!);
    const p = EDGE_BY_COLOURS.get(pieceKey(c));
    if (p === undefined || seenE.has(p)) throw new Error(`fromFacelets: invalid edge at position ${i}`);
    seenE.add(p);
    s[EP + i] = p;
    s[EO + i] = c[0] === Math.floor(EDGE_FACELETS[p]![0]! / 9) ? 0 : 1;
  });
  return s;
}

// --------------------------------------------------------------- rotations

export interface Rotation { moves: Move[]; state: CubieState }

const PRE: Move[][] = [[], [{ family: 'x', amount: 1 }], [{ family: 'x', amount: -1 }], [{ family: 'x', amount: 2 }],
  [{ family: 'z', amount: 1 }], [{ family: 'z', amount: -1 }]];
const POST: Move[][] = [[], [{ family: 'y', amount: 1 }], [{ family: 'y', amount: -1 }], [{ family: 'y', amount: 2 }]];

/** All 24 whole-cube rotations, shortest first (identity first). */
export const ROTATIONS: readonly Rotation[] = PRE.flatMap((pre) => POST.map((post) => [...pre, ...post]))
  .sort((a, b) => a.length - b.length)
  .map((moves) => ({ moves, state: applyMovesCubie(solvedState(), moves) }));

const ROTATION_CENTRES = new Set(ROTATIONS.map((r) => Array.from(r.state.subarray(CT, CT + 6)).join('')));

/**
 * Relabel pieces so the centres read as solved, keeping every piece's position:
 * the state as seen by someone who calls the current up centre "U", and so on.
 */
export function recolour(state: CubieState): CubieState {
  // Relabelling = conjugating by the rotation that the centres are in.
  const rot = ROTATIONS.find((r) => statesEqualRange(r.state, state, CT, 6));
  if (!rot) throw new Error('recolour: invalid centres');
  return multiply(invertState(rot.state), state);
}

function statesEqualRange(a: CubieState, b: CubieState, from: number, n: number): boolean {
  for (let i = from; i < from + n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Turn the whole cube (first fitting rotation, shortest first) so that the
 * centre of face index `want[pos]` sits at position `pos` for every entry,
 * then recolour. Returns null if no rotation fits.
 */
export function reframe(state: CubieState, want: Partial<Record<Face, Face>>): CubieState | null {
  const entries = Object.entries(want) as [Face, Face][];
  for (const r of ROTATIONS) {
    const t = multiply(state, r.state);
    if (entries.every(([pos, c]) => t[CT + FACE_INDEX[pos]] === FACE_INDEX[c])) return recolour(t);
  }
  return null;
}

/** Solved in any whole-cube orientation. */
export function isSolvedCubie(state: CubieState): boolean {
  const r = recolour(state);
  for (let i = 0; i < 8; i++) if (r[CP + i] !== i || r[CO + i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (r[EP + i] !== i || r[EO + i] !== 0) return false;
  return true;
}

export interface Orientation { up: Face; front: Face }

/** Which reference face's centre is currently up and front. */
export function orientationOf(state: CubieState | FaceletString): Orientation {
  if (typeof state === 'string') {
    return { up: state[4] as Face, front: state[22] as Face };
  }
  return { up: FACES[state[CT + 0]!]!, front: FACES[state[CT + 2]!]! };
}
