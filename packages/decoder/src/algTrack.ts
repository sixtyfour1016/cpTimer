/**
 * Last-layer algorithms followed move by move. A macro (see lastLayer.ts) names a whole OLL or PLL as
 * fixed-frame moves that may include rotations, slices and wide turns. The decoder's states keep the
 * centres fixed, so here each algorithm becomes a list of steps of one or two face turns in the fixed
 * frame (a slice is two opposite face turns plus a rotation, which the fixed frame drops). The decoder
 * then walks these steps against the frames, so every intermediate state of the algorithm is checked
 * against the colours seen, and every turn gets its own time.
 */
import type { Move, MoveAmount, MoveFamily } from '@cube/contracts';
import { applyMoves, isRotation, moveState, multiply, ROTATIONS, solvedState, statesEqual, stripRotations, type CubieState } from '@cube/engine';

const FACE_FAMILIES: MoveFamily[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const AMOUNTS: MoveAmount[] = [1, -1, 2];
const isFace = (m: Move) => FACE_FAMILIES.includes(m.family);

/** Slice or wide turn -> (face turns on its axis, then a rotation), found once by brute force. */
const SPLIT = new Map<string, Move[]>();
function split(m: Move): Move[] {
  const key = `${m.family}${m.amount}`;
  const hit = SPLIT.get(key);
  if (hit) return hit;
  const target = moveState(m);
  const singles: Move[][] = [[], ...FACE_FAMILIES.flatMap((family) => AMOUNTS.map((amount) => [{ family, amount }]))];
  for (const a of singles) for (const b of singles) for (const r of ROTATIONS) {
    const seq = [...a, ...b, ...r.moves];
    let s: CubieState = solvedState();
    for (const x of seq) s = multiply(s, moveState(x));
    if (statesEqual(s, target)) { SPLIT.set(key, seq); return seq; }
  }
  throw new Error(`algTrack: cannot split ${key}`);
}

/**
 * Fixed-frame steps for a move list: one step per face, slice or wide turn of the input (rotations
 * are bookkeeping and make no step). Each step is the one or two face turns that make that turn.
 */
export function algSteps(moves: readonly Move[]): Move[][] {
  const expanded: Move[] = [];
  const sizes: number[] = [];
  for (const m of moves) {
    if (isRotation(m)) { expanded.push(m); continue; }
    const parts = isFace(m) ? [m] : split(m);
    expanded.push(...parts);
    sizes.push(parts.filter((p) => !isRotation(p)).length);
  }
  const faces = stripRotations(expanded);
  const steps: Move[][] = [];
  let i = 0;
  for (const n of sizes) { if (n) steps.push(faces.slice(i, i + n)); i += n; }
  return steps;
}

/** Steps for a macro, memoised by its move list (macros repeat across frames and hypotheses). */
const memo = new Map<string, Move[][]>();
export function macroSteps(moves: readonly Move[]): Move[][] {
  const key = moves.map((m) => `${m.family}${m.amount}`).join(' ');
  let s = memo.get(key);
  if (!s) {
    s = algSteps(moves);
    if (memo.size > 20000) memo.clear();
    memo.set(key, s);
  }
  return s;
}

/** Sanity check used by tests: the steps reach the same facelets as the macro's own moves. */
export function stepsMatch(facelets: string, moves: readonly Move[]): boolean {
  return applyMoves(facelets, moves) === applyMoves(facelets, macroSteps(moves).flat());
}
