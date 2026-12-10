/**
 * Piece shapes for the WebGL cube, all our own code.
 *
 * A piece is the intersection of three orthogonal extruded 2D rounded
 * rectangles (one along each axis), meshed once per piece type from its signed
 * distance field with a small surface-nets mesher on a non-uniform grid.
 *
 * Corner radii in each 2D rectangle: LARGE where both sides of that corner are
 * inner (hidden) sides, i.e. where several pieces meet and the dark mechanism
 * shows through; SMALL where a side is on the cube's outside, so the cube's own
 * edges and vertices (and every crease to a hidden side) get a small radius.
 *
 * Canonical piece types sit at (+,+,+) corner, (+,+,0) edge and (0,0,+) centre;
 * the other slots reuse them rotated (`slotRotation`).
 */
import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Vec } from './geometry.js';

/** Half size of a piece; the rest of the unit cell is the gap showing the core. */
export const PIECE_HALF = 0.4875;
export const R_BIG = 0.24;
export const R_SMALL = 0.06;

export type PieceType = 'corner' | 'edge' | 'centre';
export const CANONICAL: Record<PieceType, Vec> = {
  corner: [1, 1, 1],
  edge: [1, 1, 0],
  centre: [0, 0, 1],
};

export function pieceType(pos: Vec): PieceType {
  const n = pos.filter((c) => c !== 0).length;
  return n === 3 ? 'corner' : n === 2 ? 'edge' : 'centre';
}

/** 2D rounded-rect distance, half extents (hx,hy), radii per quadrant. */
function rr(px: number, py: number, hx: number, hy: number, rpp: number, rpn: number, rnp: number, rnn: number): number {
  const r = px >= 0 ? (py >= 0 ? rpp : rpn) : py >= 0 ? rnp : rnn;
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/** Signed distance (negative inside) of the canonical piece of `type`. */
export function pieceSdf(type: PieceType): (x: number, y: number, z: number) => number {
  const c = CANONICAL[type];
  const hi = PIECE_HALF;
  // corner (sa, sb) of the rect on axes (a, b) is big iff neither side is outer
  const big = (a: number, sa: number, b: number, sb: number) => (c[a] === sa || c[b] === sb ? R_SMALL : R_BIG);
  const mk = (a: number, b: number) => ({
    pp: big(a, 1, b, 1), pn: big(a, 1, b, -1), np: big(a, -1, b, 1), nn: big(a, -1, b, -1),
  });
  const xy = mk(0, 1);
  const yz = mk(1, 2);
  const zx = mk(2, 0);
  return (x, y, z) => {
    const a = rr(x, y, hi, hi, xy.pp, xy.pn, xy.np, xy.nn);
    const b = rr(y, z, hi, hi, yz.pp, yz.pn, yz.np, yz.nn);
    const d = rr(z, x, hi, hi, zx.pp, zx.pn, zx.np, zx.nn);
    return Math.max(a, b, d);
  };
}

function gridCoords(n: number, m: number): number[] {
  const a: number[] = [];
  for (let i = 0; i < n; i++) a.push(m * Math.sin(((i / (n - 1)) * 2 - 1) * (Math.PI / 2)));
  return a;
}

/**
 * Surface-nets mesh of the canonical piece; `n` samples per axis.
 * One material group per canonical face in the order +x,-x,+y,-y,+z,-z,
 * chosen by each triangle's dominant normal axis.
 */
export function meshPiece(type: PieceType, n = 28): BufferGeometry {
  const f = pieceSdf(type);
  const co = gridCoords(n, PIECE_HALF + 0.045);
  const val = new Float32Array(n * n * n);
  const at = (i: number, j: number, k: number) => (i * n + j) * n + k;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) val[at(i, j, k)] = f(co[i]!, co[j]!, co[k]!);

  const cell = new Int32Array((n - 1) ** 3).fill(-1);
  const cat = (i: number, j: number, k: number) => (i * (n - 1) + j) * (n - 1) + k;
  const pos: number[] = [];
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < n - 1; j++) for (let k = 0; k < n - 1; k++) {
    const v = CORNERS.map(([a, b, c]) => val[at(i + a!, j + b!, k + c!)]!);
    let mask = 0;
    for (let q = 0; q < 8; q++) if (v[q]! < 0) mask |= 1 << q;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    for (const [e0, e1] of EDGES) {
      const v0 = v[e0!]!, v1 = v[e1!]!;
      if (v0 < 0 === v1 < 0) continue;
      const t = v0 / (v0 - v1);
      const c0 = CORNERS[e0!]!, c1 = CORNERS[e1!]!;
      sx += co[i + c0[0]!]! + (co[i + c1[0]!]! - co[i + c0[0]!]!) * t;
      sy += co[j + c0[1]!]! + (co[j + c1[1]!]! - co[j + c0[1]!]!) * t;
      sz += co[k + c0[2]!]! + (co[k + c1[2]!]! - co[k + c0[2]!]!) * t;
      cnt++;
    }
    cell[cat(i, j, k)] = pos.length / 3;
    pos.push(sx / cnt, sy / cnt, sz / cnt);
  }

  const tris: number[] = [];
  const idx = [0, 0, 0];
  for (let i = 1; i < n - 1; i++) for (let j = 1; j < n - 1; j++) for (let k = 1; k < n - 1; k++) {
    for (let a = 0; a < 3; a++) {
      const ni = i + (a === 0 ? 1 : 0), nj = j + (a === 1 ? 1 : 0), nk = k + (a === 2 ? 1 : 0);
      const v0 = val[at(i, j, k)]!, v1 = val[at(ni, nj, nk)]!;
      if (v0 < 0 === v1 < 0) continue;
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const q: number[] = [];
      for (const [db, dc] of [[-1, -1], [0, -1], [0, 0], [-1, 0]] as const) {
        idx[0] = i; idx[1] = j; idx[2] = k;
        idx[b] = idx[b]! + db;
        idx[c] = idx[c]! + dc;
        q.push(cell[cat(idx[0]!, idx[1]!, idx[2]!)]!);
      }
      if (q.some((x) => x < 0)) continue;
      if (v0 < 0) tris.push(q[0]!, q[1]!, q[2]!, q[0]!, q[2]!, q[3]!);
      else tris.push(q[0]!, q[2]!, q[1]!, q[0]!, q[3]!, q[2]!);
    }
  }

  const count = pos.length / 3;
  const nor = new Float32Array(count * 3);
  const e = 1e-3;
  for (let v = 0; v < count; v++) {
    const x = pos[v * 3]!, y = pos[v * 3 + 1]!, z = pos[v * 3 + 2]!;
    const gx = f(x + e, y, z) - f(x - e, y, z);
    const gy = f(x, y + e, z) - f(x, y - e, z);
    const gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    nor[v * 3] = gx / l; nor[v * 3 + 1] = gy / l; nor[v * 3 + 2] = gz / l;
  }

  const buckets: number[][] = [[], [], [], [], [], []];
  for (let t = 0; t < tris.length; t += 3) {
    const s = [0, 0, 0];
    for (let q = 0; q < 3; q++) for (let a = 0; a < 3; a++) s[a]! += nor[tris[t + q]! * 3 + a]!;
    let best = 0;
    for (let a = 1; a < 3; a++) if (Math.abs(s[a]!) > Math.abs(s[best]!)) best = a;
    buckets[best * 2 + (s[best]! >= 0 ? 0 : 1)]!.push(tris[t]!, tris[t + 1]!, tris[t + 2]!);
  }
  const geo = new BufferGeometry();
  const index: number[] = [];
  for (let g = 0; g < 6; g++) {
    geo.addGroup(index.length, buckets[g]!.length, g);
    index.push(...buckets[g]!);
  }
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  geo.setIndex(index);
  return geo;
}

/** The 24 proper rotations of the cube as row-major 3x3 integer matrices. */
export function rotations(): number[][] {
  const out: number[][] = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const p of perms) for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) {
    const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    m[0 * 3 + p[0]!] = sx; m[1 * 3 + p[1]!] = sy; m[2 * 3 + p[2]!] = sz;
    const det =
      m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!);
    if (det === 1) out.push(m);
  }
  return out;
}

/** A rotation (row-major 3x3) taking the canonical piece of this slot's type to `pos`. */
export function slotRotation(pos: Vec): number[] {
  const c = CANONICAL[pieceType(pos)];
  for (const m of rotations()) {
    const r = [0, 1, 2].map((i) => m[i * 3]! * c[0] + m[i * 3 + 1]! * c[1] + m[i * 3 + 2]! * c[2]!);
    if (r[0] === pos[0] && r[1] === pos[1] && r[2] === pos[2]) return m;
  }
  throw new Error('no rotation');
}
