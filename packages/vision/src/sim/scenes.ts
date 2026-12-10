/**
 * Randomised scenes and solve-like frame sequences for the stand-in renderer.
 * Everything is a pure function of the seed.
 */
import { WCA_SCHEME, type Move, type MoveFamily, type RawFrame } from '@cube/contracts';
import { applyMove, applyMoves, solvedCube, type CubeModel } from './cube.js';
import { axisRotation, lerp, mulMat, normalize, rng, type Mat3, type Vec3 } from './math.js';
import { render, type Background, type Capsule, type FrameTruth, type Rgb, type Scene } from './render.js';

export type Preset = 'webcam' | 'topdown';

export interface SceneStyle {
  preset: Preset;
  width: number;
  height: number;
  focal: number;
  /** Base pose. */
  pitch: number;
  yaw: number;
  roll: number;
  dist: number;
  offset: [number, number];
  light: Scene['light'];
  background: Background;
  stickerHalf: number;
  body: Rgb;
  noise: number;
  blur: number;
  hands: boolean;
}

const pick = <T>(rand: () => number, xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;
const range = (rand: () => number, a: number, b: number) => a + (b - a) * rand();
const deg = (d: number) => (d * Math.PI) / 180;

/** Everyday surface colours: random hue, partly greyed. */
function randomColour(rand: () => number): Rgb {
  const grey = rand() ** 2 * 0.6;
  const mix = 0.25 + 0.5 * rand();
  return [0, 0, 0].map(() => (rand() ** 2) * (1 - mix) + grey * mix) as Rgb;
}

export function randomStyle(seed: number, preset: Preset | 'mixed' = 'mixed', width = 640, height = 480): SceneStyle {
  const rand = rng(seed * 7919 + 13);
  const p: Preset = preset === 'mixed' ? (rand() < 0.65 ? 'webcam' : 'topdown') : preset;
  const warm = range(rand, -1, 1);
  const bgKind = pick(rand, ['solid', 'gradient', 'stripes', 'checker'] as const);
  const a = randomColour(rand);
  const b = randomColour(rand);
  const background: Background =
    bgKind === 'solid' ? { kind: 'solid', color: a }
      : bgKind === 'gradient' ? { kind: 'gradient', a, b }
        : bgKind === 'stripes' ? { kind: 'stripes', a, b, period: range(rand, 20, 90), angle: range(rand, 0, Math.PI) }
          : { kind: 'checker', a, b, size: range(rand, 30, 100) };
  const sign = rand() < 0.5 ? -1 : 1;
  return {
    preset: p,
    width,
    height,
    focal: width * range(rand, 0.8, 1.1),
    pitch: p === 'webcam' ? deg(range(rand, 15, 38)) : deg(range(rand, 58, 78)),
    yaw: sign * deg(range(rand, 8, 36)),
    roll: deg(range(rand, -12, 12)),
    dist: range(rand, 11, 17),
    offset: [range(rand, -0.15, 0.15), range(rand, -0.12, 0.12)],
    light: {
      dir: normalize([range(rand, -1, 1), range(rand, 0.3, 1), range(rand, 0.3, 1)]),
      ambient: range(rand, 0.35, 0.55),
      diffuse: range(rand, 0.45, 0.75),
      tint: [1 + 0.08 * warm, 1, 1 - 0.08 * warm],
      exposure: range(rand, 0.95, 1.35),
    },
    background,
    stickerHalf: rand() < 0.75 ? range(rand, 0.4, 0.45) : range(rand, 0.465, 0.48),
    body: rand() < 0.85 ? [0.012, 0.012, 0.014] : [0.05, 0.05, 0.055],
    noise: range(rand, 0, 5),
    blur: rand() < 0.3 ? 1 : 0,
    hands: rand() < 0.8,
  };
}

export interface PoseJitter { pitch: number; yaw: number; roll: number; dx: number; dy: number }

export function sceneFor(style: SceneStyle, cube: CubeModel, opts: {
  turn?: Scene['turn'];
  jitter?: PoseJitter;
  hands?: Capsule[];
  seed: number;
}): Scene {
  const j = opts.jitter ?? { pitch: 0, yaw: 0, roll: 0, dx: 0, dy: 0 };
  const rot: Mat3 = mulMat(axisRotation(2, style.roll + j.roll), mulMat(axisRotation(0, style.pitch + j.pitch), axisRotation(1, style.yaw + j.yaw)));
  const z = -style.dist;
  const pos: Vec3 = [
    ((style.offset[0] + j.dx) * style.width * style.dist) / style.focal,
    (-(style.offset[1] + j.dy) * style.height * style.dist) / style.focal,
    z,
  ];
  return {
    width: style.width,
    height: style.height,
    focal: style.focal,
    cube,
    turn: opts.turn,
    rot,
    pos,
    light: style.light,
    background: style.background,
    hands: opts.hands ?? [],
    stickerHalf: style.stickerHalf,
    body: style.body,
    noise: style.noise,
    blur: style.blur,
    seed: opts.seed,
  };
}

const FACE_FAMILIES: MoveFamily[] = ['U', 'D', 'R', 'L', 'F', 'B'];

export function randomMoves(rand: () => number, n: number, families = FACE_FAMILIES): Move[] {
  const out: Move[] = [];
  while (out.length < n) {
    const family = pick(rand, families);
    if (out.length && out[out.length - 1]!.family === family) continue;
    out.push({ family, amount: pick(rand, [1, -1, 2] as const) });
  }
  return out;
}

export interface SeqFrame {
  frame: RawFrame;
  truth: FrameTruth;
  tMs: number;
  index: number;
  /** Moves of the solution completed by this frame. */
  movesDone: number;
  /** Cube-to-camera rotation of this frame (base pose plus drift). */
  rot: Mat3;
}

/**
 * A solve-like sequence: a scrambled cube turned at a human pace with pauses,
 * the pose drifting slowly and two hands moving around the cube.
 */
export function* solveSequence(
  seed: number,
  opts: {
    frames: number; fps?: number; preset?: Preset | 'mixed'; scramble?: Move[]; moves?: Move[]; tps?: number;
    /** Hand-held motion: the whole cube tilts and shifts by tens of degrees at up to ~100 deg/s, and fingers flick. */
    handheld?: boolean;
  },
): Generator<SeqFrame> {
  const fps = opts.fps ?? 30;
  const rand = rng(seed);
  const style = randomStyle(seed, opts.preset ?? 'mixed');
  const scramble = opts.scramble ?? randomMoves(rand, 25, [...FACE_FAMILIES]);
  let cube = applyMoves(solvedCube(WCA_SCHEME), scramble);
  const moves = opts.moves ?? randomMoves(rand, 200, [...FACE_FAMILIES, 'M', 'u', 'r']);
  // Schedule: each move lasts 1/tps s, with occasional pauses.
  const tps = opts.tps ?? range(rand, 3, 8);
  const schedule: { move: Move; start: number; end: number }[] = [];
  let t = range(rand, 0.1, 0.5);
  for (const m of moves) {
    const dur = (1 / tps) * range(rand, 0.7, 1.3) * (m.amount === 2 ? 1.5 : 1);
    schedule.push({ move: m, start: t, end: t + dur });
    t += dur + (rand() < 0.15 ? range(rand, 0.2, 1.0) : 0.02);
  }
  const phase = Array.from({ length: 8 }, () => range(rand, 0, 2 * Math.PI));
  const size = (style.focal * 3) / style.dist;
  const cxImg = style.width / 2 + style.offset[0] * style.width;
  const cyImg = style.height / 2 + style.offset[1] * style.height;
  let next = 0;
  for (let i = 0; i < opts.frames; i++) {
    const time = i / fps;
    while (next < schedule.length && schedule[next]!.end <= time) cube = applyMove(cube, schedule[next++]!.move);
    const cur = schedule[next];
    const turn = cur && cur.start <= time ? { move: cur.move, fraction: (time - cur.start) / (cur.end - cur.start) } : undefined;
    const s = (k: number, f: number) => Math.sin(time * f + phase[k]!);
    const jitter: PoseJitter = opts.handheld
      ? { pitch: deg(12) * s(0, 1.9) + deg(4) * s(5, 4.3), yaw: deg(18) * s(1, 1.4) + deg(5) * s(6, 3.7), roll: deg(9) * s(2, 2.1), dx: 0.07 * s(3, 1.6), dy: 0.06 * s(4, 2.2) }
      : { pitch: deg(4) * s(0, 0.7), yaw: deg(6) * s(1, 0.5), roll: deg(3) * s(2, 0.9), dx: 0.02 * s(3, 0.4), dy: 0.02 * s(4, 0.6) };
    const hands: Capsule[] = [];
    if (style.hands) {
      const skin: Rgb = [lerp(0.55, 0.75, (phase[5]! / 6.3)), lerp(0.28, 0.42, phase[6]! / 6.3), lerp(0.18, 0.3, phase[7]! / 6.3)];
      for (const side of [-1, 1]) {
        // Fingers reaching over the side of the cube from below.
        const reach = 0.25 + 0.2 * (0.5 + 0.5 * s(side < 0 ? 5 : 6, 1.3));
        const tipX = cxImg + side * size * (0.75 - reach);
        const tipY = cyImg + size * (0.05 + 0.25 * s(7, 0.8 + side * 0.2));
        hands.push({ p0: [tipX + side * size * 0.6, tipY + size * 0.9], p1: [tipX, tipY], r: size * range(rng(seed + side), 0.11, 0.16), color: skin });
        if (opts.handheld) {
          // A second finger flicking across the front, and a thumb low on the front face.
          const flick = 0.5 + 0.5 * Math.sin(time * (7 + side) + phase[side < 0 ? 5 : 6]!);
          const fx = cxImg + side * size * (0.2 + 0.4 * flick), fy = cyImg - size * (0.35 - 0.25 * flick);
          hands.push({ p0: [fx + side * size * 0.7, fy + size * 0.2], p1: [fx, fy], r: size * 0.09, color: skin });
          hands.push({ p0: [cxImg + side * size * 0.9, cyImg + size * 0.8], p1: [cxImg + side * size * 0.25, cyImg + size * (0.25 + 0.1 * s(7, 2.5))], r: size * 0.13, color: skin });
        }
      }
    }
    const scene = sceneFor(style, cube, { turn, jitter, hands, seed: seed * 100003 + i });
    const r = render(scene);
    yield { frame: r.frame, truth: r.truth, tMs: time * 1000, index: i, movesDone: next, rot: scene.rot };
  }
}

/** Frames of the solved cube showing each face to the camera at least once, for calibration. */
export function calibrationFrames(seed: number, preset: Preset | 'mixed' = 'mixed'): RawFrame[] {
  const style = randomStyle(seed, preset);
  // Each face towards the camera for both presets: y-turns (webcam front) and x/z-turns (top-down top).
  const m = (family: MoveFamily, amount: 1 | -1 | 2): Move[] => [{ family, amount }];
  const rotations: Move[][] = [[], m('y', 1), m('y', 2), m('y', -1), m('x', 1), m('x', -1), m('x', 2), m('z', 1), m('z', -1)];
  return rotations.map((rot, i) => render(sceneFor(style, applyMoves(solvedCube(WCA_SCHEME), rot), { seed: seed * 31 + i })).frame);
}
