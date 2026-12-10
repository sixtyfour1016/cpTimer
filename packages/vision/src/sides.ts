/** Camera-relative side geometry shared by the detector and the stand-in renderer. See `ViewSide`. */
import type { ViewSide } from '@cube/contracts';

type V3 = [number, number, number];

/** Camera coordinates: x right, y up, z towards the viewer. */
export const SIDE_DIRS: readonly [ViewSide, V3][] = [
  ['right', [1, 0, 0]], ['left', [-1, 0, 0]], ['up', [0, 1, 0]],
  ['down', [0, -1, 0]], ['front', [0, 0, 1]], ['back', [0, 0, -1]],
];

export function sideOf(n: readonly number[]): ViewSide {
  let best = SIDE_DIRS[0]!;
  let bestDot = -Infinity;
  for (const s of SIDE_DIRS) {
    const d = s[1][0] * n[0]! + s[1][1] * n[1]! + s[1][2] * n[2]!;
    if (d > bestDot) {
      bestDot = d;
      best = s;
    }
  }
  return best[0];
}

/** Grid cell (row-major index) of the sticker at integer position q (each in -1..1) on camera side s. */
export function cellOf(side: ViewSide, q: readonly number[]): number {
  const [x, y, z] = q as V3;
  let r: number;
  let c: number;
  switch (side) {
    case 'up': [r, c] = [z + 1, x + 1]; break;
    case 'down': [r, c] = [1 - z, x + 1]; break;
    case 'front': [r, c] = [1 - y, x + 1]; break;
    case 'back': [r, c] = [1 - y, 1 - x]; break;
    case 'right': [r, c] = [1 - y, 1 - z]; break;
    case 'left': [r, c] = [1 - y, z + 1]; break;
  }
  return r * 3 + c;
}

/** Nearest signed permutation matrix to a 3x3 row-major matrix. */
export function snapRotation(m: readonly number[]): number[] {
  const q = new Array(9).fill(0);
  const usedRows = new Set<number>();
  const usedCols = new Set<number>();
  const entries = m.map((v, i) => ({ v, i })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
  for (const { v, i } of entries) {
    const r = Math.floor(i / 3);
    const c = i % 3;
    if (usedRows.has(r) || usedCols.has(c)) continue;
    q[i] = Math.sign(v) || 1;
    usedRows.add(r);
    usedCols.add(c);
  }
  return q;
}

export function mul3(m: readonly number[], v: readonly number[]): V3 {
  return [
    m[0]! * v[0]! + m[1]! * v[1]! + m[2]! * v[2]!,
    m[3]! * v[0]! + m[4]! * v[1]! + m[5]! * v[2]!,
    m[6]! * v[0]! + m[7]! * v[1]! + m[8]! * v[2]!,
  ];
}
