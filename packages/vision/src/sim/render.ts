/**
 * Stand-in software renderer (until @cube/synth's three.js renderer exists):
 * draws a cube with z-buffered flat-shaded quads, plus background, skin-coloured
 * hand occluders, blur and noise, and returns exact per-sticker ground truth in
 * the camera-relative convention of `FrameObservation`.
 *
 * Camera coordinates: x right, y up, z towards the viewer; the camera sits at
 * the origin looking down -z.
 */
import type { ColorLabel, Move, RawFrame, ViewSide } from '@cube/contracts';
import { applyMove, inLayer, moveAngle, moveAxis, type CubeModel } from './cube.js';
import { axisRotation, dot, IDENTITY, mulMat, mulVec, rng, type Mat3, type Vec3 } from './math.js';
import { cellOf, sideOf, snapRotation } from '../sides.js';

export type Rgb = [number, number, number];

export type Background =
  | { kind: 'solid'; color: Rgb }
  | { kind: 'gradient'; a: Rgb; b: Rgb }
  | { kind: 'stripes'; a: Rgb; b: Rgb; period: number; angle: number }
  | { kind: 'checker'; a: Rgb; b: Rgb; size: number };

/** Image-space capsule: segment p0-p1 with radius r (pixels). */
export interface Capsule { p0: [number, number]; p1: [number, number]; r: number; color: Rgb }

export interface Scene {
  width: number;
  height: number;
  focal: number;
  cube: CubeModel;
  /** A move in progress: the layer is drawn turned by `fraction` of the move. */
  turn?: { move: Move; fraction: number };
  /** Cube to camera rotation and the cube centre in camera coordinates (z < 0). */
  rot: Mat3;
  pos: Vec3;
  light: { dir: Vec3; ambient: number; diffuse: number; tint: Rgb; exposure: number };
  background: Background;
  hands: Capsule[];
  /** Sticker half-size relative to a cubie face of size 1: ~0.44 stickered, ~0.49 stickerless. */
  stickerHalf: number;
  body: Rgb;
  noise: number;
  blur: number;
  seed: number;
}

/** Linear-RGB albedo of each sticker colour. */
export const ALBEDO: Record<ColorLabel, Rgb> = {
  W: [0.82, 0.82, 0.8],
  Y: [0.85, 0.72, 0.04],
  G: [0.02, 0.42, 0.1],
  B: [0.01, 0.1, 0.55],
  R: [0.6, 0.02, 0.025],
  O: [0.92, 0.22, 0.01],
};

export interface FrameTruth {
  cubeVisible: boolean;
  bbox: [number, number, number, number];
  midTurn: boolean;
  /** Mid-turn with at least 3 stickers of the turning layer in view (what vision can see). */
  visibleTurn: boolean;
  /** How far the move in progress has turned (0..1), if any. */
  turnFraction?: number;
  /** Sides with at least one visible sticker; 9 entries, null = hidden. */
  sides: Partial<Record<ViewSide, (ColorLabel | null)[]>>;
  /** The actual colour of every sticker on every side, visible or not. */
  colors: Record<ViewSide, ColorLabel[]>;
}

export interface Rendered { frame: RawFrame; truth: FrameTruth }

const srgbEncode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const LUT_SIZE = 4096;
const ENCODE_LUT = Float32Array.from({ length: LUT_SIZE + 1 }, (_, i) => srgbEncode(i / LUT_SIZE) * 255);

export function render(scene: Scene): Rendered {
  const { width: w, height: h, focal: f } = scene;
  const n = w * h;
  const col = new Float32Array(n * 3);
  const invDepth = new Float32Array(n);
  const id = new Int32Array(n).fill(-2);
  const cx = w / 2;
  const cy = h / 2;
  fillBackground(col, w, h, scene.background);

  const stickerArea: number[] = [];
  const rotTurn = scene.turn ? axisRotation(moveAxis(scene.turn.move), moveAngle(scene.turn.move) * scene.turn.fraction) : IDENTITY;
  const midTurn = scene.turn !== undefined && scene.turn.fraction > 0.04 && scene.turn.fraction < 0.96;

  const project = (p: Vec3): [number, number, number] => [cx + (f * p[0]) / -p[2], cy - (f * p[1]) / -p[2], -1 / p[2]];

  const drawQuad = (corners: Vec3[], normal: Vec3, albedo: Rgb, pid: number): number => {
    // Back-face cull.
    if (dot(normal, corners[0]!) >= 0) return 0;
    const lit = scene.light.ambient + scene.light.diffuse * Math.max(0, dot(normal, scene.light.dir));
    const c: Rgb = [albedo[0] * lit, albedo[1] * lit, albedo[2] * lit];
    const pts = corners.map(project);
    rasterTriangle(pts[0]!, pts[1]!, pts[2]!, c, pid);
    rasterTriangle(pts[0]!, pts[2]!, pts[3]!, c, pid);
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % 4]!;
      area += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(area) / 2;
  };

  const rasterTriangle = (a: number[], b: number[], c: number[], color: Rgb, pid: number) => {
    const minX = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const minY = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
    if (Math.abs(area) < 1e-9) return;
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((b[0]! - px) * (c[1]! - py) - (b[1]! - py) * (c[0]! - px)) / area;
        const w1 = ((c[0]! - px) * (a[1]! - py) - (c[1]! - py) * (a[0]! - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2]! + w1 * b[2]! + w2 * c[2]!;
        const i = y * w + x;
        if (z <= invDepth[i]!) continue;
        invDepth[i] = z;
        id[i] = pid;
        col[i * 3] = color[0];
        col[i * 3 + 1] = color[1];
        col[i * 3 + 2] = color[2];
      }
    }
  };

  const toCam = (p: Vec3): Vec3 => {
    const v = mulVec(scene.rot, p);
    return [v[0] + scene.pos[0], v[1] + scene.pos[1], v[2] + scene.pos[2]];
  };

  const LOCAL_NORMALS: Vec3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  scene.cube.cubies.forEach((cb, ci) => {
    const turning = scene.turn !== undefined && inLayer(scene.turn.move, cb.pos);
    const extra = turning ? rotTurn : IDENTITY;
    const orient = mulMat(extra, cb.rot);
    const centre = mulVec(extra, cb.pos);
    const toCube = (local: Vec3): Vec3 => {
      const v = mulVec(orient, local);
      return [v[0] + centre[0], v[1] + centre[1], v[2] + centre[2]];
    };
    for (const ln of LOCAL_NORMALS) {
      const normalCam = mulVec(scene.rot, mulVec(orient, ln));
      const [u, v] = tangents(ln);
      const quad = (offset: number, half: number) =>
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t]) =>
          toCam(toCube([
            ln[0] * offset + (u[0] * s! + v[0] * t!) * half,
            ln[1] * offset + (u[1] * s! + v[1] * t!) * half,
            ln[2] * offset + (u[2] * s! + v[2] * t!) * half,
          ])),
        );
      drawQuad(quad(0.5, 0.5), normalCam, scene.body, -1);
      const si = scene.cube.stickers.findIndex((s) => s.cubie === ci && dot(s.localNormal, ln) === 1);
      if (si >= 0) {
        stickerArea[si] = drawQuad(quad(0.502, scene.stickerHalf), normalCam, ALBEDO[scene.cube.stickers[si]!.color], si);
      }
    }
  });

  for (const hand of scene.hands) drawCapsule(col, id, w, h, hand);
  if (scene.blur > 0) boxBlur(col, w, h, scene.blur);

  // Truth.
  const visiblePx = new Array(scene.cube.stickers.length).fill(0);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) {
    const v = id[i]!;
    if (v >= 0) visiblePx[v]++;
    if (v >= -1) {
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const q = snapRotation(scene.rot);
  const sides: FrameTruth['sides'] = {};
  const colors = {} as FrameTruth['colors'];
  // Past the halfway point a turning layer is labelled where it is about to land.
  const truthCube = scene.turn && scene.turn.fraction >= 0.5 ? applyMove(scene.cube, scene.turn.move) : scene.cube;
  let turningVisible = 0;
  scene.cube.stickers.forEach((s, si) => {
    const area = stickerArea[si] ?? 0;
    const visible = area >= 12 && visiblePx[si]! >= 0.5 * area;
    const cb = truthCube.cubies[s.cubie]!;
    const side = sideOf(mulVec(q, mulVec(cb.rot, s.localNormal)));
    const cell = cellOf(side, mulVec(q, cb.pos) as Vec3);
    (colors[side] ??= new Array(9))[cell] = s.color;
    if (!visible) return;
    if (scene.turn && inLayer(scene.turn.move, scene.cube.cubies[s.cubie]!.pos)) turningVisible++;
    const grid = (sides[side] ??= new Array(9).fill(null));
    grid[cell] = s.color;
  });

  // Encode with tint, exposure, gamma and noise.
  const rand = rng(scene.seed);
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
  const data = new Uint8ClampedArray(n * 4);
  const { tint, exposure } = scene.light;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const lin = col[i * 3 + k]! * tint[k]! * exposure;
      data[i * 4 + k] = ENCODE_LUT[Math.round(Math.min(1, Math.max(0, lin)) * LUT_SIZE)]! + (scene.noise > 0 ? gauss() * scene.noise : 0);
    }
    data[i * 4 + 3] = 255;
  }
  const cubeVisible = x1 >= 0;
  return {
    frame: { width: w, height: h, data },
    truth: { cubeVisible, bbox: cubeVisible ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : [0, 0, 0, 0], midTurn, visibleTurn: midTurn && turningVisible >= 3, turnFraction: scene.turn?.fraction, sides, colors },
  };
}

function tangents(n: Vec3): [Vec3, Vec3] {
  if (n[0] !== 0) return [[0, 1, 0], [0, 0, 1]];
  if (n[1] !== 0) return [[1, 0, 0], [0, 0, 1]];
  return [[1, 0, 0], [0, 1, 0]];
}

function fillBackground(col: Float32Array, w: number, h: number, bg: Background): void {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c: Rgb;
      switch (bg.kind) {
        case 'solid': c = bg.color; break;
        case 'gradient': {
          const t = y / h;
          c = [bg.a[0] + (bg.b[0] - bg.a[0]) * t, bg.a[1] + (bg.b[1] - bg.a[1]) * t, bg.a[2] + (bg.b[2] - bg.a[2]) * t];
          break;
        }
        case 'stripes': {
          const u = x * Math.cos(bg.angle) + y * Math.sin(bg.angle);
          c = Math.floor(u / bg.period) % 2 === 0 ? bg.a : bg.b;
          break;
        }
        case 'checker':
          c = (Math.floor(x / bg.size) + Math.floor(y / bg.size)) % 2 === 0 ? bg.a : bg.b;
          break;
      }
      const i = (y * w + x) * 3;
      col[i] = c[0];
      col[i + 1] = c[1];
      col[i + 2] = c[2];
    }
  }
}

function drawCapsule(col: Float32Array, id: Int32Array, w: number, h: number, cap: Capsule): void {
  const [ax, ay] = cap.p0;
  const [bx, by] = cap.p1;
  const minX = Math.max(0, Math.floor(Math.min(ax, bx) - cap.r));
  const maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + cap.r));
  const minY = Math.max(0, Math.floor(Math.min(ay, by) - cap.r));
  const maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by) + cap.r));
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
      const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
      if (d > cap.r) continue;
      const shade = 0.75 + 0.25 * Math.sqrt(1 - (d / cap.r) ** 2);
      const i = y * w + x;
      col[i * 3] = cap.color[0] * shade;
      col[i * 3 + 1] = cap.color[1] * shade;
      col[i * 3 + 2] = cap.color[2] * shade;
      id[i] = -3;
    }
  }
}

function boxBlur(col: Float32Array, w: number, h: number, r: number): void {
  const tmp = new Float32Array(col.length);
  const pass = (src: Float32Array, dst: Float32Array, horizontal: boolean) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s0 = 0, s1 = 0, s2 = 0, cnt = 0;
        for (let k = -r; k <= r; k++) {
          const xx = horizontal ? x + k : x;
          const yy = horizontal ? y : y + k;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = (yy * w + xx) * 3;
          s0 += src[j]!;
          s1 += src[j + 1]!;
          s2 += src[j + 2]!;
          cnt++;
        }
        const i = (y * w + x) * 3;
        dst[i] = s0 / cnt;
        dst[i + 1] = s1 / cnt;
        dst[i + 2] = s2 / cnt;
      }
    }
  };
  pass(col, tmp, true);
  pass(tmp, col, false);
}
