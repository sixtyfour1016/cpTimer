/**
 * Face refiner (task 07): a small CNN trained on auto-labelled real footage. Given a rough
 * outline of one cube face (4 corners in lattice order: (u, v) = (-0.5, -0.5), (2.5, -0.5),
 * (2.5, 2.5), (-0.5, 2.5)), it predicts the true outline, the probability that a real face
 * is there, and the 9 sticker colours in the outline's row-major order.
 *
 * The patch geometry and colour handling must match train/train_faces.py exactly.
 */
import type { ColorLabel, RawFrame } from '@cube/contracts';
import { applyH, fitHomography, type Homography } from '../lattice.js';
import { decodeF32, dense, run, type CnnBackend, type DenseLayer, type Layer, type Tensor } from './cnn.js';

export type Quad = [number, number][];
export const REFINER_COLOURS: readonly ColorLabel[] = ['W', 'Y', 'G', 'B', 'R', 'O'];

export interface FaceRefinerModel {
  /** Patch size, margin around the face, and the corner output unit, in patch pixels. */
  patch: number; margin: number; half: number;
  trunk: Layer[]; corners: DenseLayer; face: DenseLayer; colour1: DenseLayer; colour2: DenseLayer;
  /** Runs the trunk instead of `run` (e.g. on a GPU, gpuCnn.node.ts); the heads stay in TypeScript. */
  backend?: CnnBackend;
}

export interface RefinedFace {
  quad: Quad;
  /** Probability that a real face lies within half a sticker of the input outline. */
  face: number;
  /** Per sticker, probabilities over REFINER_COLOURS. */
  colours: number[][];
}

interface WeightsJson {
  patch: number; margin: number; half: number;
  layers: { kind: 'conv' | 'dense'; inC?: number; outC?: number; stride?: number; inN?: number; outN?: number; relu: boolean; w: string; b: string }[];
  heads: Record<'corners' | 'face' | 'colour1' | 'colour2', { inN: number; outN: number; w: string; b: string }>;
}

export function loadFaceRefiner(json: WeightsJson): FaceRefinerModel {
  const layer = (l: WeightsJson['layers'][number]): Layer =>
    l.kind === 'conv'
      ? { kind: 'conv', inC: l.inC!, outC: l.outC!, stride: l.stride!, relu: l.relu, w: decodeF32(l.w), b: decodeF32(l.b) }
      : { kind: 'dense', inN: l.inN!, outN: l.outN!, relu: l.relu, w: decodeF32(l.w), b: decodeF32(l.b) };
  const head = (h: WeightsJson['heads']['face']): DenseLayer => ({ kind: 'dense', inN: h.inN, outN: h.outN, relu: false, w: decodeF32(h.w), b: decodeF32(h.b) });
  return { patch: json.patch, margin: json.margin, half: json.half, trunk: json.layers.map(layer), corners: head(json.heads.corners), face: head(json.heads.face), colour1: head(json.heads.colour1), colour2: head(json.heads.colour2) };
}

/** Homography mapping patch pixels to image pixels so the quad fills the patch's inner square. */
export function patchHomography(quad: Quad, patch: number, margin: number): Homography | null {
  const a = margin, b = patch - margin;
  const corners: [number, number][] = [[a, a], [b, a], [b, b], [a, b]];
  return fitHomography(corners.map(([u, v], i) => ({ u, v, x: quad[i]![0], y: quad[i]![1] })));
}

/**
 * Sample the patch like PIL's Image.transform(PERSPECTIVE, BILINEAR): output pixel (x, y)
 * reads the input at H(x + 0.5, y + 0.5), with input pixel centres at +0.5. Outside is black.
 */
export function warpPatch(frame: RawFrame, H: Homography, PATCH: number): Tensor {
  const n = PATCH * PATCH;
  const data = new Float32Array(3 * n);
  const { width: W, height: Hh, data: px } = frame;
  for (let y = 0; y < PATCH; y++) for (let x = 0; x < PATCH; x++) {
    const [sx, sy] = applyH(H, x + 0.5, y + 0.5);
    const fx = sx - 0.5, fy = sy - 0.5;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const ax = fx - x0, ay = fy - y0;
    const o = y * PATCH + x;
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (const [dx, dy, wt] of [[0, 0, (1 - ax) * (1 - ay)], [1, 0, ax * (1 - ay)], [0, 1, (1 - ax) * ay], [1, 1, ax * ay]] as const) {
        const xx = x0 + dx, yy = y0 + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < Hh) s += wt * px[(yy * W + xx) * 4 + c]!;
      }
      data[c * n + o] = (s / 255 - 0.45) / 0.25;
    }
  }
  return { c: 3, h: PATCH, w: PATCH, data };
}

function softmax(v: ArrayLike<number>): number[] {
  const m = Math.max(...Array.from(v));
  const e = Array.from(v, (x) => Math.exp(x - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
}

/** Mean and sample standard deviation of each channel over the central 6x6 pixels of each lattice cell. */
export function cellStats(t: Tensor, patch: number, margin: number): Float32Array[] {
  const cell = (patch - 2 * margin) / 3;
  const n = patch * patch;
  const out: Float32Array[] = [];
  for (let i = 0; i < 9; i++) {
    const cx = Math.floor(margin + ((i % 3) + 0.5) * cell), cy = Math.floor(margin + (Math.floor(i / 3) + 0.5) * cell);
    const r = new Float32Array(6);
    for (let ch = 0; ch < 3; ch++) {
      let s = 0, s2 = 0;
      for (let y = cy - 3; y < cy + 3; y++) for (let x = cx - 3; x < cx + 3; x++) { const v = t.data[ch * n + y * patch + x]!; s += v; s2 += v * v; }
      const mean = s / 36;
      r[ch] = mean;
      r[3 + ch] = Math.sqrt(Math.max(0, (s2 - 36 * mean * mean) / 35));
    }
    out.push(r);
  }
  return out;
}

export function refineFace(model: FaceRefinerModel, frame: RawFrame, quad: Quad): RefinedFace | null {
  const H = patchHomography(quad, model.patch, model.margin);
  if (!H) return null;
  const patch = warpPatch(frame, H, model.patch);
  const feat = (model.backend ?? run)(model.trunk, patch);
  const c = dense(feat, model.corners);
  const f = dense(feat, model.face)[0]!;
  // Colours per cell: centre-pixel statistics plus the global features, as in train_faces.py.
  const cells = cellStats(patch, model.patch, model.margin);
  const k = new Float32Array(54);
  for (let i = 0; i < 9; i++) {
    const v = new Float32Array(6 + feat.length);
    v.set(cells[i]!, 0);
    v.set(feat, 6);
    k.set(dense(dense(v, { ...model.colour1, relu: true }), model.colour2), i * 6);
  }
  const out: Quad = [];
  const mid = model.patch / 2;
  for (let i = 0; i < 4; i++) out.push(applyH(H, c[2 * i]! * model.half + mid, c[2 * i + 1]! * model.half + mid) as [number, number]);
  return { quad: out, face: 1 / (1 + Math.exp(-f)), colours: Array.from({ length: 9 }, (_, i) => softmax(k.subarray(i * 6, i * 6 + 6))) };
}
