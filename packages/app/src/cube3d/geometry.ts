/**
 * Pure geometry for the 3D cube. Logical coordinates are right-handed:
 * x toward R, y toward U, z toward F. Cubie slots are (x, y, z) in {-1,0,1}.
 */
import type { Face, Move } from '@cube/contracts';

export type Vec = [number, number, number];

export interface MoveGeometry {
  /** Axis index: 0 = x, 1 = y, 2 = z. */
  axis: 0 | 1 | 2;
  /** Turned layers: slots with min <= coordinate <= max along the axis. */
  min: number;
  max: number;
  /** Signed degrees, counter-clockwise positive seen from +axis (right-handed). */
  angle: number;
}

// family -> [axis, min, max, clockwise quarter in degrees about +axis]
const FAMILY: Record<string, [0 | 1 | 2, number, number, number]> = {
  R: [0, 1, 1, -90], L: [0, -1, -1, 90], M: [0, 0, 0, 90],
  r: [0, 0, 1, -90], l: [0, -1, 0, 90], x: [0, -1, 1, -90],
  U: [1, 1, 1, -90], D: [1, -1, -1, 90], E: [1, 0, 0, 90],
  u: [1, 0, 1, -90], d: [1, -1, 0, 90], y: [1, -1, 1, -90],
  F: [2, 1, 1, -90], B: [2, -1, -1, 90], S: [2, 0, 0, -90],
  f: [2, 0, 1, -90], b: [2, -1, 0, 90], z: [2, -1, 1, -90],
};

export function moveGeometry(move: Move): MoveGeometry {
  const g = FAMILY[move.family];
  if (!g) throw new Error(`unknown move family ${move.family}`);
  return { axis: g[0], min: g[1], max: g[2], angle: g[3] * move.amount };
}

/** Does this move turn the cubie in slot `pos`? */
export function turnsCubie(geo: MoveGeometry, pos: Vec): boolean {
  const c = pos[geo.axis];
  return c >= geo.min && c <= geo.max;
}

/** Rotate a vector about a logical axis by a multiple of 90 degrees (exact). */
export function rotateVec(v: Vec, axis: 0 | 1 | 2, deg: number): Vec {
  const r = (deg * Math.PI) / 180;
  const c = Math.round(Math.cos(r));
  const s = Math.round(Math.sin(r));
  const [x, y, z] = v;
  const out: Vec =
    axis === 0 ? [x, y * c - z * s, y * s + z * c]
    : axis === 1 ? [x * c + z * s, y, -x * s + z * c]
    : [x * c - y * s, x * s + y * c, z];
  return [out[0] + 0, out[1] + 0, out[2] + 0];
}

export const FACE_ORDER: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B'];

export const FACE_NORMAL: Record<Face, Vec> = {
  U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1],
};

export function faceOfNormal(n: Vec): Face {
  for (const f of FACE_ORDER) {
    const v = FACE_NORMAL[f];
    if (v[0] === n[0] && v[1] === n[1] && v[2] === n[2]) return f;
  }
  throw new Error(`not a face normal: ${n}`);
}

/** Index into a facelet string of the sticker on slot `pos` facing `face`. */
export function faceletIndex(pos: Vec, face: Face): number {
  const [x, y, z] = pos;
  let row: number;
  let col: number;
  switch (face) {
    case 'U': row = z + 1; col = x + 1; break;
    case 'D': row = 1 - z; col = x + 1; break;
    case 'F': row = 1 - y; col = x + 1; break;
    case 'B': row = 1 - y; col = 1 - x; break;
    case 'R': row = 1 - y; col = 1 - z; break;
    case 'L': row = 1 - y; col = z + 1; break;
  }
  return FACE_ORDER.indexOf(face) * 9 + row * 3 + col;
}

/** Faces of slot `pos` that lie on the outside of the cube. */
export function outerFaces(pos: Vec): Face[] {
  return FACE_ORDER.filter((f) => {
    const n = FACE_NORMAL[f];
    return n[0] * pos[0] + n[1] * pos[1] + n[2] * pos[2] === 1;
  });
}

/** Smooth ease in/out for a turn, 0..1 -> 0..1. */
export function ease(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}
