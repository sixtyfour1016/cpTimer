import type { FrameObservation } from '@cube/contracts';
import { ModelObservationTracker, MODEL_CROP_SIDE } from '../../../vision/src/model-observation.js';
import { readCubeBoxes, readPoseOutput, type Letterbox } from '../../../vision/src/model-tensors.js';
import { loadBrowserModelSessions } from './browser-model-observe.js';

const DETECTOR_SIDE = 640;
const POSE_SIDE = 256;
type Box = { rect: [number, number, number, number]; score: number };

function letterbox(source: CanvasImageSource, left: number, top: number, width: number, height: number, target: OffscreenCanvas) {
  const scale = Math.min(target.width / width, target.height / height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const x = Math.floor((target.width - w) / 2);
  const y = Math.floor((target.height - h) / 2);
  const ctx = target.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#727272';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.drawImage(source, left, top, width, height, x, y, w, h);
  return { transform: { scale, x, y, width, height } satisfies Letterbox, pixels: ctx.getImageData(0, 0, target.width, target.height).data };
}

/** Live camera frames use the same pinned browser models, detector and temporal pose fitter as reconstruction. */
export async function createBrowserLiveObserver(
  progress: (name: string, fraction: number, attempt: number) => void = () => {},
): Promise<{ observe: (frame: ImageBitmap, tMs: number) => Promise<FrameObservation>; close: () => Promise<void> }> {
  const models = await loadBrowserModelSessions(progress);
  const { ort, box: detector, pose } = models;
  const tracker = new ModelObservationTracker();
  const det = new OffscreenCanvas(DETECTOR_SIDE, DETECTOR_SIDE);
  const read = new OffscreenCanvas(POSE_SIDE, POSE_SIDE);
  const fit = new OffscreenCanvas(MODEL_CROP_SIDE, MODEL_CROP_SIDE);
  let frameIndex = 0;
  let previous: { rect: [number, number, number, number]; energy: number } | undefined;
  let previousPixels: Uint8ClampedArray | undefined;
  let closed = false;

  async function run<T>(model: typeof pose, pixels: Uint8ClampedArray, edge: number, decode: (data: Float32Array, dims: readonly number[]) => T): Promise<T> {
    const size = edge * edge;
    const channels = new Float32Array(3 * size);
    for (let i = 0; i < size; i++) for (let k = 0; k < 3; k++) channels[k * size + i] = pixels[4 * i + k]! / 255;
    const tensor = new ort.Tensor('float32', channels, [1, 3, edge, edge]);
    try {
      const outputs = await model.run({ [model.inputNames[0]!]: tensor });
      try {
        const output = outputs[model.outputNames[0]!];
        if (!(output?.data instanceof Float32Array)) throw new Error('Unexpected ONNX output type.');
        return decode(output.data, output.dims);
      } finally {
        for (const output of Object.values(outputs)) output.dispose();
      }
    } finally {
      tensor.dispose();
    }
  }

  return {
    async observe(source, tMs) {
      if (closed) throw new Error('Browser camera vision has stopped.');
      const width = source.width;
      const height = source.height;
      if (width < 16 || height < 16) throw new Error('The camera has not produced a usable frame yet.');
      const d = letterbox(source, 0, 0, width, height, det);
      const boxes = await run(detector, d.pixels, DETECTOR_SIDE, (data, dims) => readCubeBoxes(data, dims, d.transform));
      const before = previousPixels;
      const prior = previous;
      const distance = (a: number[], b: number[]) => Math.hypot((a[0]! + a[2]!) - (b[0]! + b[2]!), (a[1]! + a[3]!) - (b[1]! + b[3]!)) / 2;
      const ranked = boxes.map((candidate: Box) => {
        const [l, t, r, b] = candidate.rect;
        const w = r - l;
        const h = b - t;
        const linked = Boolean(prior && distance(candidate.rect, prior.rect) < Math.max(w, h) * 0.7);
        let energy = 0;
        if (before) {
          for (let y = 1; y <= 6; y++) for (let x = 1; x <= 6; x++) {
            const lx = Math.min(639, Math.max(0, Math.round((l + w * x / 7) * d.transform.scale + d.transform.x)));
            const ly = Math.min(639, Math.max(0, Math.round((t + h * y / 7) * d.transform.scale + d.transform.y)));
            const offset = 4 * (ly * DETECTOR_SIDE + lx);
            for (let c = 0; c < 3; c++) energy += Math.abs(d.pixels[offset + c]! - before[offset + c]!);
          }
          energy /= 36 * 3 * 255;
        }
        const smoothed = linked && prior ? 0.55 * energy + 0.45 * prior.energy : energy;
        return { ...candidate, linked, energy: smoothed, value: candidate.score + Math.min(0.85, 4 * smoothed) + (linked ? 0.04 : 0) };
      });
      previousPixels = d.pixels;
      const chosen = ranked.sort((a, b) => b.value - a.value)[0];
      const index = frameIndex++;
      if (!chosen) {
        previous = undefined;
        return tracker.process({ frame: index, tMs, box: null, points: [] }).observation;
      }
      if (prior && !chosen.linked) tracker.reset();
      previous = { rect: chosen.rect, energy: chosen.energy };
      const [l, t, r, b] = chosen.rect;
      const dx = Math.round((r - l) * 0.26);
      const dy = Math.round((b - t) * 0.26);
      const x = Math.max(0, l - dx);
      const y = Math.max(0, t - dy);
      const cw = Math.min(width, r + dx) - x;
      const ch = Math.min(height, b + dy) - y;
      const z = letterbox(source, x, y, cw, ch, read);
      const q = letterbox(source, x, y, cw, ch, fit);
      const { points, landmarks } = await run(pose, z.pixels, POSE_SIDE, (data, dims) => readPoseOutput(data, dims, z.transform));
      const position = <T extends { x: number; y: number }>(p: T): T => ({ ...p, x: p.x * q.transform.scale + q.transform.x, y: p.y * q.transform.scale + q.transform.y });
      const processed = tracker.process({
        frame: index,
        tMs,
        box: chosen.rect,
        points: points.map(position),
        landmarks: landmarks.map(position),
        rgba: q.pixels,
        cropTransform: [x, y, q.transform.scale, q.transform.x, q.transform.y],
      });
      const cameraObservation = processed.observation as FrameObservation & { cubeBox?: { x: number; y: number; w: number; h: number } };
      cameraObservation.cubeBox = { x: l / width, y: t / height, w: (r - l) / width, h: (b - t) / height };
      return cameraObservation;
    },
    async close() {
      if (closed) return;
      closed = true;
      tracker.reset();
      await models.release();
    },
  };
}
