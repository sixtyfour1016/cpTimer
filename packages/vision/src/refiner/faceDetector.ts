/**
 * Whole-frame face detector (train/train_detector.py): a small fully convolutional network that
 * proposes cube faces as outlines (4 corners, lattice order) for the face refiner to confirm.
 * Input is the frame letterboxed into width x height (320 x 240); output is a stride-8 grid with a
 * face-centre logit and the corner offsets per cell.
 */
import type { RawFrame } from '@cube/contracts';
import { decodeF32, run, type CnnBackend, type Layer } from './cnn.js';

export interface FaceDetectorModel { width: number; height: number; stride: number; layers: Layer[]; backend?: CnnBackend }

interface WeightsJson {
  width: number; height: number; stride: number;
  layers: { kind: 'conv'; inC: number; outC: number; stride: number; relu: boolean; w: string; b: string }[];
}

export function loadFaceDetector(json: WeightsJson): FaceDetectorModel {
  return {
    width: json.width, height: json.height, stride: json.stride,
    layers: json.layers.map((l): Layer => ({ kind: 'conv', inC: l.inC, outC: l.outC, stride: l.stride, relu: l.relu, w: decodeF32(l.w), b: decodeF32(l.b) })),
  };
}

export interface DetectedFace { score: number; quad: [number, number][] }

/** Box-filtered resize of the frame into the model input (letterboxed, centred), normalised like training. */
function input(model: FaceDetectorModel, frame: RawFrame): { data: Float32Array; scale: number; ox: number; oy: number } {
  const { width: W, height: H } = model;
  const scale = Math.min(W / frame.width, H / frame.height);
  const ox = (W - frame.width * scale) / 2, oy = (H - frame.height * scale) / 2;
  const data = new Float32Array(3 * W * H).fill((0 - 0.45) / 0.25);
  const step = 1 / scale;
  for (let y = 0; y < H; y++) {
    const sy0 = (y - oy) * step, sy1 = sy0 + step;
    if (sy0 < 0 || sy1 > frame.height) continue;
    for (let x = 0; x < W; x++) {
      const sx0 = (x - ox) * step, sx1 = sx0 + step;
      if (sx0 < 0 || sx1 > frame.width) continue;
      // Average of the source pixels the output pixel covers (whole pixels; scale <= 1 assumed).
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = Math.floor(sy0); yy < Math.ceil(sy1); yy++) for (let xx = Math.floor(sx0); xx < Math.ceil(sx1); xx++) {
        const o = (yy * frame.width + xx) * 4;
        r += frame.data[o]!; g += frame.data[o + 1]!; b += frame.data[o + 2]!; n++;
      }
      const o = y * W + x;
      data[o] = (r / n / 255 - 0.45) / 0.25;
      data[W * H + o] = (g / n / 255 - 0.45) / 0.25;
      data[2 * W * H + o] = (b / n / 255 - 0.45) / 0.25;
    }
  }
  return { data, scale, ox, oy };
}

/** Faces above `min` score (local maxima of the centre map), outlines in frame pixels. */
export function detectFaces(model: FaceDetectorModel, frame: RawFrame, min = 0.3): DetectedFace[] {
  const { data, scale, ox, oy } = input(model, frame);
  const out = (model.backend ?? run)(model.layers, { c: 3, h: model.height, w: model.width, data });
  const GW = model.width / model.stride, GH = model.height / model.stride, n = GW * GH;
  const p = (i: number) => 1 / (1 + Math.exp(-out[i]!));
  const faces: DetectedFace[] = [];
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x, s = p(i);
    if (s <= min) continue;
    let peak = true;
    for (let dy = -1; dy <= 1 && peak; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if ((dx || dy) && yy >= 0 && xx >= 0 && yy < GH && xx < GW && p(yy * GW + xx) > s) { peak = false; break; }
    }
    if (!peak) continue;
    const quad: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      const u = (out[(1 + 2 * k) * n + i]! + x + 0.5) * model.stride, v = (out[(2 + 2 * k) * n + i]! + y + 0.5) * model.stride;
      quad.push([(u - ox) / scale, (v - oy) / scale]);
    }
    faces.push({ score: s, quad });
  }
  return faces.sort((a, b) => b.score - a.score);
}
