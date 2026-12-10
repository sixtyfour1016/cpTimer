/**
 * Downsampled Lab image and sticker-like blob extraction: connected regions of
 * near-uniform colour, separated by the dark plastic between stickers.
 */
import type { RawFrame } from '@cube/contracts';
import { L_WEIGHT, type Lab } from './colour.js';

export interface LabImage {
  width: number;
  height: number;
  /** Full-resolution pixels per image pixel. */
  scale: number;
  L: Float32Array;
  A: Float32Array;
  B: Float32Array;
  /** 1 where the full-resolution image has a thin dark line (gap between stickers) in this pixel. */
  gap: Uint8Array;
  /** Full-resolution lightness. */
  fullL: Float32Array;
  fullWidth: number;
  fullHeight: number;
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
/** Lab f(t) on t in [0, 1.25], 4096 steps. */
const F_STEPS = 4096;
const F_MAX = 1.25;
const F_LUT = Float32Array.from({ length: F_STEPS + 1 }, (_, i) => {
  const t = (i / F_STEPS) * F_MAX;
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
});
const f = (t: number) => F_LUT[Math.round(Math.min(t, F_MAX) * (F_STEPS / F_MAX))]!;

/**
 * Half-resolution Lab (averaged in linear light), full-resolution lightness,
 * and a mask of thin dark lines (the gaps between stickers, even the hairline
 * seams of a stickerless cube). Lines are found on the min-pooled lightness so
 * a 1-pixel seam survives downsampling.
 */
export function labImage(frame: RawFrame, scale = 2, fullResGaps = false): LabImage {
  const fw = frame.width;
  const fh = frame.height;
  const w = Math.floor(fw / scale);
  const h = Math.floor(fh / scale);
  const L = new Float32Array(w * h);
  const A = new Float32Array(w * h);
  const B = new Float32Array(w * h);
  const minL = new Float32Array(w * h);
  const fullL = new Float32Array(fw * fh);
  const d = frame.data;
  const inv = 1 / (scale * scale);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, mn = 1e9;
      for (let dy = 0; dy < scale; dy++) {
        let p = (y * scale + dy) * fw + x * scale;
        for (let dx = 0; dx < scale; dx++, p++) {
          const lr = LIN[d[p * 4]!]!;
          const lg = LIN[d[p * 4 + 1]!]!;
          const lb = LIN[d[p * 4 + 2]!]!;
          r += lr;
          g += lg;
          b += lb;
          const l = 116 * f(0.2126 * lr + 0.7152 * lg + 0.0722 * lb) - 16;
          fullL[p] = l;
          if (l < mn) mn = l;
        }
      }
      r *= inv;
      g *= inv;
      b *= inv;
      const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
      const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
      const j = y * w + x;
      L[j] = 116 * fy - 16;
      A[j] = 500 * (fx - fy);
      B[j] = 200 * (fy - fz);
      minL[j] = mn;
    }
  }
  const gap = fullResGaps ? fullResValleys(fullL, fw, fh, w, h, scale) : valleys(minL, w, h);
  return { width: w, height: h, scale, L, A, B, gap, fullL, fullWidth: fw, fullHeight: fh };
}

/** Full-resolution variant of `valleys`, reported per downsampled pixel. */
function fullResValleys(L: Float32Array, fw: number, fh: number, w: number, h: number, scale: number, depth = 6, R = 4): Uint8Array {
  const full = valleys(L, fw, fh, depth, R);
  const gap = new Uint8Array(w * h);
  for (let y = 0; y < h * scale; y++) for (let x = 0; x < w * scale; x++) if (full[y * fw + x]) gap[Math.floor(y / scale) * w + Math.floor(x / scale)] = 1;
  return gap;
}

/** Pixels darker (by `depth`) than pixels on both sides within R along some direction. */
function valleys(L: Float32Array, w: number, h: number, depth = 6, R = 2): Uint8Array {
  const gap = new Uint8Array(w * h);
  const d0 = 1, d1 = w, d2 = w + 1, d3 = w - 1;
  for (let y = R; y < h - R; y++) {
    for (let x = R; x < w - R; x++) {
      const i = y * w + x;
      const l = L[i]! + depth;
      let hit = false;
      for (let k = 1; k <= R && !hit; k++) {
        hit =
          (l < L[i - k * d0]! && l < L[i + k * d0]!) ||
          (l < L[i - k * d1]! && l < L[i + k * d1]!) ||
          (l < L[i - k * d2]! && l < L[i + k * d2]!) ||
          (l < L[i - k * d3]! && l < L[i + k * d3]!);
      }
      if (hit) gap[i] = 1;
    }
  }
  return gap;
}

export interface Blob {
  area: number;
  cx: number;
  cy: number;
  /** Covariance of pixel positions. */
  sxx: number;
  sxy: number;
  syy: number;
  lab: Lab;
  /** Fraction of the blob's outline that borders plastic or a gap (not another colour). */
  gapBorder: number;
}

/** Dark, unsaturated pixels: the plastic body (or shadow). */
function isPlastic(L: number, a: number, b: number): boolean {
  return L < 12 || (L < 34 && a * a + b * b < 64);
}

export interface BlobResult {
  blobs: Blob[];
  /** 1 where a pixel is sticker-like colour, 0 for plastic and gap valleys. */
  valid: Uint8Array;
}

export function findBlobs(img: LabImage, tolerance = 7): BlobResult {
  const { width: w, height: h, L, A, B } = img;
  const n = w * h;
  const parent = new Int32Array(n);
  const valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    parent[i] = i;
    valid[i] = isPlastic(L[i]!, A[i]!, B[i]!) ? 0 : 1;
  }
  for (let i = 0; i < n; i++) if (img.gap[i]) valid[i] = 0;
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const tol2 = tolerance * tolerance;
  const close = (i: number, j: number) => {
    const dl = (L[i]! - L[j]!) * L_WEIGHT;
    const da = A[i]! - A[j]!;
    const db = B[i]! - B[j]!;
    return dl * dl + da * da + db * db < tol2;
  };
  const union = (i: number, j: number) => {
    const a = find(i);
    const b = find(j);
    if (a !== b) parent[a < b ? b : a] = a < b ? a : b;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!valid[i]) continue;
      if (x + 1 < w && valid[i + 1] && close(i, i + 1)) union(i, i + 1);
      if (y + 1 < h && valid[i + w] && close(i, i + w)) union(i, i + w);
    }
  }
  // Compact labels, then moments per label.
  const label = new Int32Array(n).fill(-1);
  const rootLabel = new Int32Array(n).fill(-1);
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const r = find(i);
    if (rootLabel[r]! < 0) rootLabel[r] = count++;
    label[i] = rootLabel[r]!;
  }
  const K = 11;
  const st = new Float64Array(count * K);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const lb = label[i]!;
      if (lb < 0) continue;
      const o = lb * K;
      st[o]!++;
      st[o + 1]! += x;
      st[o + 2]! += y;
      st[o + 3]! += x * x;
      st[o + 4]! += x * y;
      st[o + 5]! += y * y;
      st[o + 6]! += L[i]!;
      st[o + 7]! += A[i]!;
      st[o + 8]! += B[i]!;
    }
  }
  // Outline: a neighbour outside the blob is gap-side (9) when a plastic/gap pixel lies
  // within three pixels in that direction (covers anti-aliased sticker edges),
  // otherwise another colour region (10).
  const DX = [-1, 1, 0, 0];
  const DY = [0, 0, -1, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const lb = label[i]!;
      if (lb < 0 || st[lb * K]! < 4) continue;
      for (let q = 0; q < 4; q++) {
        const dx = DX[q]!;
        const dy = DY[q]!;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (label[ny * w + nx] === lb) continue;
        let gapSide = false;
        for (let k = 1; k <= 3; k++) {
          const px = x + dx * k;
          const py = y + dy * k;
          if (px < 0 || py < 0 || px >= w || py >= h) break;
          if (!valid[py * w + px]) {
            gapSide = true;
            break;
          }
        }
        st[lb * K + (gapSide ? 9 : 10)]!++;
      }
    }
  }
  const blobs: Blob[] = [];
  for (let lb = 0; lb < count; lb++) {
    const o = lb * K;
    const a = st[o]!;
    if (a < 4) continue;
    const cx = st[o + 1]! / a;
    const cy = st[o + 2]! / a;
    const border = st[o + 9]! + st[o + 10]!;
    blobs.push({
      area: a,
      cx: cx + 0.5,
      cy: cy + 0.5,
      sxx: st[o + 3]! / a - cx * cx + 1 / 12,
      sxy: st[o + 4]! / a - cx * cy,
      syy: st[o + 5]! / a - cy * cy + 1 / 12,
      lab: [st[o + 6]! / a, st[o + 7]! / a, st[o + 8]! / a],
      gapBorder: border > 0 ? st[o + 9]! / border : 0,
    });
  }
  return { blobs, valid };
}

/**
 * Whether the line between two sticker blobs crosses something much darker
 * than both (plastic, or a stickerless seam), at full resolution. True between
 * stickers; false between touching patches of a patterned background.
 */
export function crossesGap(img: LabImage, a: Blob, b: Blob): boolean {
  const s = img.scale;
  const [x0, y0, x1, y1] = [a.cx * s, a.cy * s, b.cx * s, b.cy * s];
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
  const m = Math.min(a.lab[0], b.lab[0]);
  const limit = Math.min(0.72 * m, m - 12);
  for (let k = 1; k < steps; k++) {
    const t = k / steps;
    const x = Math.floor(x0 + (x1 - x0) * t);
    const y = Math.floor(y0 + (y1 - y0) * t);
    if (x < 0 || y < 0 || x >= img.fullWidth || y >= img.fullHeight) return false;
    if (img.fullL[y * img.fullWidth + x]! < limit) return true;
  }
  return false;
}

/** Ratio near 1 for a filled parallelogram (or ellipse); larger for ragged or hollow shapes. */
export function shapeRatio(b: Blob): number {
  const det = b.sxx * b.syy - b.sxy * b.sxy;
  return det > 0 ? (12 * Math.sqrt(det)) / b.area : Infinity;
}

/** Ratio of the principal axes of the blob (>= 1). */
export function elongation(b: Blob): number {
  const tr = b.sxx + b.syy;
  const det = b.sxx * b.syy - b.sxy * b.sxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc;
  const l2 = Math.max(1e-9, tr / 2 - disc);
  return Math.sqrt(l1 / l2);
}
