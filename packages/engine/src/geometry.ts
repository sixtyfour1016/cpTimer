/**
 * 3D geometry of the facelets and the facelet permutation of every quarter
 * turn. Everything else in the engine (cubie move tables, notation checks) is
 * derived from this file, so a move is defined in exactly one place: an axis,
 * the layers it turns and a direction.
 *
 * Coordinates: +x = R, +y = U, +z = F, each in {-1, 0, 1}.
 */
import { FACES, type Face, type MoveFamily } from '@cube/contracts';

export type Vec = readonly [number, number, number];

const NORMALS: Record<Face, Vec> = {
  U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
};

/** Position of facelet (row r, column c) of a face, following the net in contracts/cube.ts. */
function faceletPosition(face: Face, r: number, c: number): Vec {
  switch (face) {
    case 'U': return [c - 1, 1, r - 1];
    case 'D': return [c - 1, -1, 1 - r];
    case 'F': return [c - 1, 1 - r, 1];
    case 'B': return [1 - c, 1 - r, -1];
    case 'R': return [1, 1 - r, 1 - c];
    case 'L': return [-1, 1 - r, c - 1];
  }
}

interface Facelet { pos: Vec; normal: Vec }

const FACELETS: readonly Facelet[] = FACES.flatMap((face) =>
  Array.from({ length: 9 }, (_, i) => ({
    pos: faceletPosition(face, Math.floor(i / 3), i % 3),
    normal: NORMALS[face],
  })),
);

const key = (p: Vec, n: Vec) => `${p.join(',')}|${n.join(',')}`;
const INDEX_OF = new Map(FACELETS.map((f, i) => [key(f.pos, f.normal), i]));

/** Quarter turn clockwise when looking from +axis towards the origin. */
function rotateCw(v: Vec, axis: 0 | 1 | 2): Vec {
  const [x, y, z] = v;
  if (axis === 0) return [x, z, -y];
  if (axis === 1) return [-z, y, x];
  return [y, -x, z];
}

/** Axis, layers turned (coordinate along the axis) and direction (+1 = clockwise seen from +axis). */
export interface MoveSpec { axis: 0 | 1 | 2; layers: readonly number[]; dir: 1 | -1 }

export const MOVE_SPECS: Record<MoveFamily, MoveSpec> = {
  R: { axis: 0, layers: [1], dir: 1 },
  L: { axis: 0, layers: [-1], dir: -1 },
  M: { axis: 0, layers: [0], dir: -1 },
  r: { axis: 0, layers: [0, 1], dir: 1 },
  l: { axis: 0, layers: [-1, 0], dir: -1 },
  x: { axis: 0, layers: [-1, 0, 1], dir: 1 },
  U: { axis: 1, layers: [1], dir: 1 },
  D: { axis: 1, layers: [-1], dir: -1 },
  E: { axis: 1, layers: [0], dir: -1 },
  u: { axis: 1, layers: [0, 1], dir: 1 },
  d: { axis: 1, layers: [-1, 0], dir: -1 },
  y: { axis: 1, layers: [-1, 0, 1], dir: 1 },
  F: { axis: 2, layers: [1], dir: 1 },
  B: { axis: 2, layers: [-1], dir: -1 },
  S: { axis: 2, layers: [0], dir: 1 },
  f: { axis: 2, layers: [0, 1], dir: 1 },
  b: { axis: 2, layers: [-1, 0], dir: -1 },
  z: { axis: 2, layers: [-1, 0, 1], dir: 1 },
};

/**
 * Facelet permutation of `quarters` quarter turns (1..3) of a family:
 * after the move, facelet j shows what facelet src[j] showed before.
 */
export function faceletPermutation(family: MoveFamily, quarters: number): number[] {
  const { axis, layers, dir } = MOVE_SPECS[family];
  const turns = (((dir * quarters) % 4) + 4) % 4;
  const src = FACELETS.map((_, i) => i);
  FACELETS.forEach((f, i) => {
    if (!layers.includes(f.pos[axis])) return;
    let p = f.pos;
    let n = f.normal;
    for (let t = 0; t < turns; t++) {
      p = rotateCw(p, axis);
      n = rotateCw(n, axis);
    }
    const j = INDEX_OF.get(key(p, n));
    if (j === undefined) throw new Error('geometry: facelet rotated off the cube');
    src[j] = i;
  });
  return src;
}

/** Facelet indices of each corner position, clockwise, U/D facelet first (Kociemba order). */
export const CORNER_FACELETS: readonly (readonly [number, number, number])[] = [
  [8, 9, 20], // URF
  [6, 18, 38], // UFL
  [0, 36, 47], // ULB
  [2, 45, 11], // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];

/** Facelet indices of each edge position, reference facelet first (Kociemba order). */
export const EDGE_FACELETS: readonly (readonly [number, number])[] = [
  [5, 10], // UR
  [7, 19], // UF
  [3, 37], // UL
  [1, 46], // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];

export const CORNER_NAMES = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'] as const;
export const EDGE_NAMES = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'] as const;
