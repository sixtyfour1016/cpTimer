/**
 * Synthetic training data for the turn reader (docs: packages/decoder/docs/phase-search.md, v2).
 *
 *   npx tsx packages/vision/scripts/export-motion.ts OUT_DIR --clips 100 --seed 1
 *
 * Renders solve-like clips (sim/scenes.ts) with motion blur (averaged sub-frames) and, for every other frame, writes a 64x64 crop around the
 * cube from the previous, current and next frame (uint8 RGB, 3 x 3 x 64 x 64, channel-major) to
 * OUT_DIR/x.u8, and the label to OUT_DIR/y.json. The label is per camera slab: axis x/y/z (image right,
 * image up, towards camera) x slab neg/mid/pos, each 0 = still, 1 = turning +, 2 = turning -
 * (+ = counter-clockwise looking from +axis, the MotionCue convention).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import type { Move, MoveFamily, RawFrame } from '@cube/contracts';
import { warpPatch } from '../src/refiner/faceRefiner.js';
import { moveAngle, moveAxis } from '../src/sim/cube.js';
import { mulVec, rng, type Mat3, type Vec3 } from '../src/sim/math.js';
import { solveSequence, type Preset } from '../src/sim/scenes.js';

export const MOTION_PATCH = 64;

const SLABS: Record<string, number[]> = {
  U: [1], D: [-1], R: [1], L: [-1], F: [1], B: [-1], M: [0], E: [0], S: [0],
  u: [0, 1], d: [-1, 0], r: [0, 1], l: [-1, 0], f: [0, 1], b: [-1, 0], x: [-1, 0, 1], y: [-1, 0, 1], z: [-1, 0, 1],
};

/** 9 slab labels (camera axis * 3 + slab index neg/mid/pos), 0 still / 1 + / 2 -. */
export function slabLabels(move: Move | undefined, rot: Mat3): number[] {
  const out = new Array(9).fill(0);
  if (!move) return out;
  const axis = moveAxis(move);
  const e: Vec3 = [0, 0, 0];
  e[axis] = 1;
  const v = mulVec(rot, e);
  const k = [0, 1, 2].reduce((a, b) => (Math.abs(v[b]!) > Math.abs(v[a]!) ? b : a), 0);
  const s = Math.sign(v[k]!);
  const dir = Math.sign(moveAngle(move)) * s;
  for (const l of SLABS[move.family]!) out[k * 3 + (l * s + 1)] = dir > 0 ? 1 : 2;
  return out;
}

/** Square crop around a box, sampled to MOTION_PATCH pixels, as uint8 RGB channel-major. */
export function cropPatch(frame: RawFrame, cx: number, cy: number, side: number): Uint8Array {
  const s = side / MOTION_PATCH;
  const t = warpPatch(frame, [s, 0, cx - side / 2, 0, s, cy - side / 2, 0, 0, 1], MOTION_PATCH);
  const out = new Uint8Array(t.data.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round((t.data[i]! * 0.25 + 0.45) * 255)));
  return out;
}

const FAMILIES: [MoveFamily, number][] = [['R', 5], ['U', 5], ['L', 2], ['F', 1.5], ['D', 1], ['B', 0.5], ['M', 0.6], ['r', 0.6], ['u', 0.3], ['y', 0.5], ['x', 0.2], ['S', 0.1], ['f', 0.2]];

function moveList(rand: () => number, n: number): Move[] {
  const total = FAMILIES.reduce((a, [, w]) => a + w, 0);
  const out: Move[] = [];
  while (out.length < n) {
    let r = rand() * total, i = 0;
    for (; i < FAMILIES.length - 1 && (r -= FAMILIES[i]![1]) > 0; i++);
    const family = FAMILIES[i]![0];
    if (out.length && out[out.length - 1]!.family === family) continue;
    out.push({ family, amount: rand() < 0.2 ? 2 : rand() < 0.5 ? 1 : -1 });
  }
  return out;
}


async function main() {
  const args = process.argv.slice(2);
  const out = args[0]!;
  const opt = (k: string, d: number) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
  const clips = opt('clips', 100), seed0 = opt('seed', 1), framesPerClip = opt('frames', 120);
  mkdirSync(out, { recursive: true });
  const labels: { clip: number; frame: number; y: number[]; fraction: number | null; visible: boolean }[] = [];
  writeFileSync(`${out}/x.u8`, new Uint8Array(0));
  for (let c = 0; c < clips; c++) {
    const seed = seed0 * 100000 + c;
    const rand = rng(seed * 31 + 7);
    const preset: Preset = rand() < 0.8 ? 'webcam' : 'topdown';
    const fps = rand() < 0.5 ? 25 : 30;
    const moves = moveList(rand, 200);
    const tps = 3 + 9 * rand();
    // Motion blur: render K sub-frames per frame and average the first `open` of them (shutter 1/K..1).
    const K = 3, open = 1 + Math.floor(rand() * K);
    const handheld = rand() < 0.8;
    const sub = [...solveSequence(seed, { frames: framesPerClip * K, fps: fps * K, preset, moves, tps, handheld })];
    const frames = Array.from({ length: framesPerClip }, (_, i) => {
      const group = sub.slice(i * K, i * K + open);
      const mid = group[Math.floor((group.length - 1) / 2)]!;
      const data = new Uint8ClampedArray(mid.frame.data.length);
      for (let j = 0; j < data.length; j++) { let v = 0; for (const g of group) v += g.frame.data[j]!; data[j] = v / group.length; }
      return { ...mid, frame: { ...mid.frame, data } };
    });
    sub.length = 0;
    for (let i = 1; i + 1 < frames.length; i += 2) {
      const f = frames[i]!;
      const [bx, by, bw, bh] = f.truth.bbox;
      const visible = f.truth.cubeVisible && bw > 8;
      if (!visible) continue;
      // Wide scale and offset jitter: on real footage the box from vision may cover one face or the whole cube.
      const size = Math.max(bw, bh);
      const side = size * (0.55 + 1.05 * rand());
      const cx = bx + bw / 2 + (rand() - 0.5) * 0.4 * size, cy = by + bh / 2 + (rand() - 0.5) * 0.4 * size;
      const turning = f.truth.turnFraction !== undefined && f.truth.turnFraction > 0 && f.truth.turnFraction < 1;
      const move = turning ? moves[f.movesDone] : undefined;
      const parts = [frames[i - 1]!, f, frames[i + 1]!].map((g) => cropPatch(g.frame, cx, cy, side));
      const buf = new Uint8Array(parts.length * parts[0]!.length);
      parts.forEach((p, j) => buf.set(p, j * p.length));
      appendFileSync(`${out}/x.u8`, buf);
      labels.push({ clip: seed, frame: i, y: slabLabels(move, f.rot), fraction: turning ? f.truth.turnFraction! : null, visible });
    }
    // Labels after every clip, so training can start on a partial set.
    writeFileSync(`${out}/y.json`, JSON.stringify({ patch: MOTION_PATCH, frames: 3, samples: labels }));
    console.log(`${out}: ${c + 1}/${clips} clips, ${labels.length} samples`);
  }
}

if (process.argv[1]?.endsWith('export-motion.ts')) await main();
