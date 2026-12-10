/**
 * Turn reader (train/train_motion.py): from three consecutive frames cropped around the cube, the
 * probability that each camera slab is turning and which way. Slabs are camera axis x / y / z (image
 * right, image up, towards camera) times neg / mid / pos; directions follow MotionCue (+1 =
 * counter-clockwise looking from +axis).
 *
 * Crop and pixel handling must match scripts/export-motion.ts (`cropPatch`).
 */
import type { CameraAxis, MotionCue, RawFrame } from '@cube/contracts';
import { decodeF32, run, type Layer } from './cnn.js';
import { warpPatch } from './faceRefiner.js';

export interface TurnReaderModel { patch: number; layers: Layer[] }

interface WeightsJson {
  patch: number;
  layers: { kind: 'conv' | 'dense'; inC?: number; outC?: number; stride?: number; inN?: number; outN?: number; relu: boolean; w: string; b: string }[];
}

export function loadTurnReader(json: WeightsJson): TurnReaderModel {
  return {
    patch: json.patch,
    layers: json.layers.map((l): Layer =>
      l.kind === 'conv'
        ? { kind: 'conv', inC: l.inC!, outC: l.outC!, stride: l.stride!, relu: l.relu, w: decodeF32(l.w), b: decodeF32(l.b) }
        : { kind: 'dense', inN: l.inN!, outN: l.outN!, relu: l.relu, w: decodeF32(l.w), b: decodeF32(l.b) }),
  };
}

/** Per slab (axis * 3 + neg/mid/pos): probabilities [still, turning +, turning -]. */
export type SlabProbs = [number, number, number][];

/** Square crop of `side` pixels centred on (cx, cy), as the network input (normalised like warpPatch). */
export function turnInput(model: TurnReaderModel, frames: [RawFrame, RawFrame, RawFrame], cx: number, cy: number, side: number): Float32Array {
  const P = model.patch, s = side / P;
  const H = [s, 0, cx - side / 2, 0, s, cy - side / 2, 0, 0, 1];
  const out = new Float32Array(9 * P * P);
  frames.forEach((f, i) => {
    // Round-trip through uint8 like the exported training data.
    const t = warpPatch(f, H, P).data;
    for (let j = 0; j < t.length; j++) {
      const u = Math.max(0, Math.min(255, Math.round((t[j]! * 0.25 + 0.45) * 255)));
      out[i * t.length + j] = (u / 255 - 0.45) / 0.25;
    }
  });
  return out;
}

export function readTurn(model: TurnReaderModel, input: Float32Array): SlabProbs {
  const P = model.patch;
  const logits = run(model.layers, { c: 9, h: P, w: P, data: input });
  const out: SlabProbs = [];
  for (let k = 0; k < 9; k++) {
    const z = [logits[3 * k]!, logits[3 * k + 1]!, logits[3 * k + 2]!];
    const m = Math.max(...z);
    const e = z.map((v) => Math.exp(v - m));
    const s = e[0]! + e[1]! + e[2]!;
    out.push([e[0]! / s, e[1]! / s, e[2]! / s]);
  }
  return out;
}

const AXES: CameraAxis[] = ['x', 'y', 'z'];
const SLAB: MotionCue['layers'][number][] = ['neg', 'mid', 'pos'];

/** Slab probabilities as MotionCues (one per slab and direction above `min`). */
export function toMotionCues(p: SlabProbs, min = 0.02): MotionCue[] {
  const cues: MotionCue[] = [];
  p.forEach(([, plus, minus], k) => {
    for (const [direction, conf] of [[1, plus], [-1, minus]] as const) {
      if (conf >= min) cues.push({ axis: AXES[Math.floor(k / 3)]!, layers: [SLAB[k % 3]!], direction, angleDeg: 0, confidence: conf });
    }
  });
  return cues;
}

/** Back from MotionCues to slab probabilities (still = 1 - the two directions). */
export function fromMotionCues(cues: readonly MotionCue[] | undefined): SlabProbs {
  const p: SlabProbs = Array.from({ length: 9 }, () => [1, 0, 0] as [number, number, number]);
  for (const c of cues ?? []) {
    for (const l of c.layers) {
      const k = AXES.indexOf(c.axis) * 3 + SLAB.indexOf(l);
      p[k]![c.direction > 0 ? 1 : 2] = Math.max(p[k]![c.direction > 0 ? 1 : 2], c.confidence);
    }
  }
  for (const s of p) s[0] = Math.max(0, 1 - s[1] - s[2]);
  return p;
}
