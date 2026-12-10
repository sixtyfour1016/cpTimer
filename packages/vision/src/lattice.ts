/**
 * Fit 3x3 sticker lattices (one per visible face) to blob centroids.
 *
 * A hypothesis is an anchor blob plus two neighbours giving the lattice step
 * vectors a, b. It must agree with the anchor's own shape (a sticker is the
 * parallelogram spanned by s*a, s*b), then it is scored by how many blobs land
 * on lattice points inside some 3x3 window. The best is refined with a
 * homography and removed; repeat for the next face.
 */
import type { Blob } from './blobs.js';

export type Homography = number[]; // 3x3 row-major, maps lattice (u, v) to image (x, y)

export interface FaceFit {
  /** Lattice (u, v) in 0..2 to image coordinates of the blob image. */
  H: Homography;
  inliers: { blob: Blob; u: number; v: number }[];
  /** The lattice is the true face (e.g. from the learned refiner): never shift its 3x3 window. */
  fixed?: boolean;
}

export function applyH(H: Homography, u: number, v: number): [number, number] {
  const w = H[6]! * u + H[7]! * v + H[8]!;
  return [(H[0]! * u + H[1]! * v + H[2]!) / w, (H[3]! * u + H[4]! * v + H[5]!) / w];
}

export function invertH(H: Homography): Homography {
  const [a, b, c, d, e, f, g, h, i] = H as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Image step vectors along u and v at lattice point (u, v). */
export function jacobian(H: Homography, u: number, v: number): [[number, number], [number, number]] {
  const p = applyH(H, u, v);
  const pu = applyH(H, u + 0.01, v);
  const pv = applyH(H, u, v + 0.01);
  return [[(pu[0] - p[0]) / 0.01, (pu[1] - p[1]) / 0.01], [(pv[0] - p[0]) / 0.01, (pv[1] - p[1]) / 0.01]];
}

/** Solve A x = b (n x n) by Gaussian elimination with partial pivoting. */
export function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r]![c]! / M[c]![c]!;
      for (let j = c; j <= n; j++) M[r]![j]! -= k * M[c]![j]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** Least squares via normal equations. */
export function leastSquares(rows: number[][], rhs: number[]): number[] | null {
  const m = rows[0]!.length;
  const AtA = Array.from({ length: m }, () => new Array(m).fill(0));
  const Atb = new Array(m).fill(0);
  rows.forEach((r, k) => {
    for (let i = 0; i < m; i++) {
      Atb[i] += r[i]! * rhs[k]!;
      for (let j = 0; j < m; j++) AtA[i]![j] += r[i]! * r[j]!;
    }
  });
  return solve(AtA, Atb);
}

/** Homography from >= 4 correspondences, affine from 3. */
export function fitHomography(pts: { u: number; v: number; x: number; y: number }[], affineOnly = false): Homography | null {
  if (pts.length < 3) return null;
  if (affineOnly || pts.length === 3 || distinctLines(pts) < 2) {
    const rows: number[][] = [];
    const rhs: number[] = [];
    for (const p of pts) {
      rows.push([p.u, p.v, 1, 0, 0, 0]);
      rhs.push(p.x);
      rows.push([0, 0, 0, p.u, p.v, 1]);
      rhs.push(p.y);
    }
    const s = leastSquares(rows, rhs);
    return s ? [...s, 0, 0, 1] : null;
  }
  const rows: number[][] = [];
  const rhs: number[] = [];
  for (const p of pts) {
    rows.push([p.u, p.v, 1, 0, 0, 0, -p.u * p.x, -p.v * p.x]);
    rhs.push(p.x);
    rows.push([0, 0, 0, p.u, p.v, 1, -p.u * p.y, -p.v * p.y]);
    rhs.push(p.y);
  }
  const s = leastSquares(rows, rhs);
  return s ? [...s, 1] : null;
}

/** Number of distinct rows and columns covered, minus one: < 2 means the points are too degenerate for a homography. */
function distinctLines(pts: { u: number; v: number }[]): number {
  return Math.min(new Set(pts.map((p) => p.u)).size, new Set(pts.map((p) => p.v)).size);
}

interface Hypothesis {
  anchor: Blob;
  a: [number, number];
  b: [number, number];
}

const cross = (p: [number, number], q: [number, number]) => p[0] * q[1] - p[1] * q[0];
const len = (p: [number, number]) => Math.hypot(p[0], p[1]);

/** Whether a, b are consistent with the anchor's shape: Cov ~ s^2/12 (a a^T + b b^T). */
function shapeAgrees(anchor: Blob, a: [number, number], b: [number, number], loose = false): boolean {
  const pxx = (a[0] * a[0] + b[0] * b[0]) / 12;
  const pxy = (a[0] * a[1] + b[0] * b[1]) / 12;
  const pyy = (a[1] * a[1] + b[1] * b[1]) / 12;
  // M = P^-1 Cov; for a match M = s^2 I.
  const det = pxx * pyy - pxy * pxy;
  if (det <= 0) return false;
  const i00 = pyy / det, i01 = -pxy / det, i11 = pxx / det;
  const m00 = i00 * anchor.sxx + i01 * anchor.sxy;
  const m01 = i00 * anchor.sxy + i01 * anchor.syy;
  const m10 = i01 * anchor.sxx + i11 * anchor.sxy;
  const m11 = i01 * anchor.sxy + i11 * anchor.syy;
  const tr = m00 + m11;
  const dm = m00 * m11 - m01 * m10;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - dm));
  const e1 = tr / 2 + disc;
  const e2 = tr / 2 - disc;
  if (e2 <= 0) return false;
  const s2 = tr / 2;
  return loose ? e1 / e2 < 2.6 && s2 > 0.3 && s2 < 1.3 : e1 / e2 < 1.9 && s2 > 0.5 && s2 < 1.15;
}

const TOL = 0.3;

/** Score a hypothesis: lattice inliers inside the best 3x3 window. */
function score(h: Hypothesis, blobs: Blob[]): { u: number; v: number; blob: Blob }[] {
  const det = cross(h.a, h.b);
  const hits: { u: number; v: number; blob: Blob; err: number }[] = [];
  for (const blob of blobs) {
    if (blob.area < h.anchor.area * 0.35 || blob.area > h.anchor.area * 2.8) continue;
    const dx = blob.cx - h.anchor.cx;
    const dy = blob.cy - h.anchor.cy;
    const u = (dx * h.b[1] - dy * h.b[0]) / det;
    const v = (h.a[0] * dy - h.a[1] * dx) / det;
    const ru = Math.round(u);
    const rv = Math.round(v);
    if (Math.abs(ru) > 2 || Math.abs(rv) > 2) continue;
    const err = Math.hypot(u - ru, v - rv);
    if (err > TOL) continue;
    if (blob !== h.anchor && !shapeAgrees(blob, h.a, h.b, true)) continue;
    hits.push({ u: ru, v: rv, blob, err });
  }
  let best: typeof hits = [];
  for (let ou = -2; ou <= 0; ou++) {
    for (let ov = -2; ov <= 0; ov++) {
      const cells = new Map<number, (typeof hits)[number]>();
      for (const hit of hits) {
        const u = hit.u - ou;
        const v = hit.v - ov;
        if (u < 0 || u > 2 || v < 0 || v > 2) continue;
        const k = u * 3 + v;
        const prev = cells.get(k);
        if (!prev || hit.err < prev.err) cells.set(k, { ...hit, u, v });
      }
      if (cells.size > best.length) best = [...cells.values()];
    }
  }
  return best.map(({ u, v, blob }) => ({ u, v, blob }));
}

/** Re-collect inliers with a fitted homography; returns the refined fit. */
function refine(inliers: FaceFit['inliers'], blobs: Blob[]): FaceFit | null {
  let current = inliers;
  let H: Homography | null = null;
  for (let iter = 0; iter < 2; iter++) {
    H = fitHomography(current.map((p) => ({ u: p.u, v: p.v, x: p.blob.cx, y: p.blob.cy })));
    if (!H) return null;
    const next: FaceFit['inliers'] = [];
    for (let u = 0; u < 3; u++) {
      for (let v = 0; v < 3; v++) {
        const [x, y] = applyH(H, u, v);
        const [ju, jv] = jacobian(H, u, v);
        const pitch = Math.min(len(ju), len(jv));
        let bestBlob: Blob | null = null;
        let bestD = TOL * pitch;
        for (const b of blobs) {
          const d = Math.hypot(b.cx - x, b.cy - y);
          if (d < bestD && shapeAgrees(b, ju, jv, true)) {
            bestD = d;
            bestBlob = b;
          }
        }
        if (bestBlob) next.push({ u, v, blob: bestBlob });
      }
    }
    if (next.length < current.length) break;
    current = next;
  }
  return H ? { H, inliers: current } : null;
}

export interface LatticeOptions {
  maxFaces?: number;
  minInliers?: number;
  /** Rejects a fitted face, e.g. one whose stickers have no gaps between them. */
  accept?: (fit: FaceFit) => boolean;
}

export function findFaces(candidates: Blob[], opts: LatticeOptions = {}): FaceFit[] {
  const maxFaces = opts.maxFaces ?? 3;
  const minInliers = opts.minInliers ?? 3;
  let pool = candidates;
  const faces: FaceFit[] = [];
  for (let attempt = 0; attempt < maxFaces + 4 && faces.length < maxFaces && pool.length >= minInliers; attempt++) {
    let best: FaceFit['inliers'] = [];
    for (const anchor of pool) {
      // Long side of the sticker: the lattice step is at most ~1.3x that, even on foreshortened faces.
      const tr = anchor.sxx + anchor.syy;
      const det = anchor.sxx * anchor.syy - anchor.sxy * anchor.sxy;
      const longSide = Math.sqrt(12 * (tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det))));
      const neighbours = pool.filter((b) => b !== anchor && Math.hypot(b.cx - anchor.cx, b.cy - anchor.cy) < longSide * 3.2);
      for (let i = 0; i < neighbours.length; i++) {
        for (let j = i + 1; j < neighbours.length; j++) {
          const a: [number, number] = [neighbours[i]!.cx - anchor.cx, neighbours[i]!.cy - anchor.cy];
          const b: [number, number] = [neighbours[j]!.cx - anchor.cx, neighbours[j]!.cy - anchor.cy];
          if (Math.abs(cross(a, b)) < 0.5 * len(a) * len(b)) continue;
          const r = len(a) / len(b);
          if (r < 0.2 || r > 5) continue;
          // Also try half steps: a covered row or column leaves only neighbours two cells away.
          const half = (p: [number, number]): [number, number] => [p[0] / 2, p[1] / 2];
          for (const [sa, sb] of [[a, b], [half(a), b], [a, half(b)], [half(a), half(b)]] as [[number, number], [number, number]][]) {
            if (!shapeAgrees(anchor, sa, sb)) continue;
            const s = score({ anchor, a: sa, b: sb }, pool);
            if (s.length > best.length) best = s;
          }
        }
      }
    }
    if (best.length < minInliers) break;
    const fit = refine(best, pool);
    if (!fit || fit.inliers.length < minInliers) break;
    const ok = !opts.accept || opts.accept(fit);
    if (ok) faces.push(fit);
    const used = new Set((ok ? fit.inliers : best).map((p) => p.blob));
    pool = pool.filter((b) => !used.has(b));
  }
  return faces;
}
