/**
 * Cube state and move notation shared by every package.
 *
 * Facelet order follows the Kociemba convention used by most 3x3 solvers:
 * faces in U, R, F, D, L, B order, 9 facelets each, row-major as the face is
 * drawn on a standard net (U above F, L-F-R-B in a row, D below F).
 *
 *              |U1 U2 U3|
 *              |U4 U5 U6|
 *              |U7 U8 U9|
 *     |L1 L2 L3|F1 F2 F3|R1 R2 R3|B1 B2 B3|
 *     |L4 L5 L6|F4 F5 F6|R4 R5 R6|B4 B5 B6|
 *     |L7 L8 L9|F7 F8 F9|R7 R8 R9|B7 B8 B9|
 *              |D1 D2 D3|
 *              |D4 D5 D6|
 *              |D7 D8 D9|
 *
 * String index = faceIndex * 9 + (facelet - 1), faceIndex from FACES.
 */

export type Face = 'U' | 'R' | 'F' | 'D' | 'L' | 'B';

export const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];

/**
 * 54 characters from 'URFDLB'. Each character names the face whose centre
 * colour that facelet currently shows. Solved = 'UUUUUUUUURRRRRRRRRFFFFFFFFF...'.
 */
export type FaceletString = string;

export const SOLVED_FACELETS: FaceletString =
  'UUUUUUUUU' + 'RRRRRRRRR' + 'FFFFFFFFF' + 'DDDDDDDDD' + 'LLLLLLLLL' + 'BBBBBBBBB';

/** Outer turns, wide turns (lowercase), slices and whole-cube rotations. */
export type MoveFamily =
  | 'U' | 'D' | 'R' | 'L' | 'F' | 'B'
  | 'u' | 'd' | 'r' | 'l' | 'f' | 'b'
  | 'M' | 'E' | 'S'
  | 'x' | 'y' | 'z';

/** 1 = clockwise quarter, -1 = prime, 2 = half turn. */
export type MoveAmount = 1 | -1 | 2;

export interface Move {
  family: MoveFamily;
  amount: MoveAmount;
}

/** A move with when it happened, relative to the start of the video (ms). */
export interface TimedMove {
  move: Move;
  startMs: number;
  endMs: number;
  /** 0..1. Ground truth and smart-cube moves use 1. */
  confidence: number;
}

/** Physical sticker colours. The colour scheme maps them to faces. */
export type ColorLabel = 'W' | 'Y' | 'G' | 'B' | 'R' | 'O';

/** Which colour sits on which face when the cube is solved and held in the reference orientation. */
export type ColorScheme = Record<Face, ColorLabel>;

/** WCA standard scheme, white top, green front. */
export const WCA_SCHEME: ColorScheme = { U: 'W', D: 'Y', F: 'G', B: 'B', R: 'R', L: 'O' };
