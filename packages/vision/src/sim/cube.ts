/**
 * Geometric cube model for the stand-in renderer: 26 cubies, each with an
 * integer position and orientation. Moves rotate the cubies of a layer, so
 * no cube-state engine is needed (stand-in until @cube/synth exists).
 *
 * Cube coordinates: +x = R, +y = U, +z = F; cubie centres in {-1, 0, 1}.
 */
import type { ColorLabel, ColorScheme, Face, Move, MoveFamily } from '@cube/contracts';
import { axisRotation, mulMat, mulVec, type Mat3, type Vec3 } from './math.js';

export interface Cubie {
  home: Vec3;
  pos: Vec3;
  /** Orientation: cubie-local to cube coordinates. */
  rot: Mat3;
}

export interface Sticker {
  cubie: number;
  /** Outward normal in cubie-local (= home) coordinates. */
  localNormal: Vec3;
  color: ColorLabel;
}

const NORMAL_FACE: [Vec3, Face][] = [
  [[1, 0, 0], 'R'], [[-1, 0, 0], 'L'], [[0, 1, 0], 'U'], [[0, -1, 0], 'D'], [[0, 0, 1], 'F'], [[0, 0, -1], 'B'],
];

export interface CubeModel {
  cubies: Cubie[];
  stickers: Sticker[];
}

export function solvedCube(scheme: ColorScheme): CubeModel {
  const cubies: Cubie[] = [];
  const stickers: Sticker[] = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && y === 0 && z === 0) continue;
        const home: Vec3 = [x, y, z];
        const i = cubies.length;
        cubies.push({ home, pos: [x, y, z], rot: [1, 0, 0, 0, 1, 0, 0, 0, 1] });
        for (const [n, face] of NORMAL_FACE) {
          if (n[0] * x + n[1] * y + n[2] * z === 1) stickers.push({ cubie: i, localNormal: n, color: scheme[face] });
        }
      }
    }
  }
  return { cubies, stickers };
}

interface Spec { axis: 0 | 1 | 2; layers: number[]; dir: 1 | -1 }

/** Same conventions as @cube/engine: dir +1 = clockwise seen from +axis. */
const SPECS: Record<MoveFamily, Spec> = {
  R: { axis: 0, layers: [1], dir: 1 }, L: { axis: 0, layers: [-1], dir: -1 }, M: { axis: 0, layers: [0], dir: -1 },
  r: { axis: 0, layers: [0, 1], dir: 1 }, l: { axis: 0, layers: [-1, 0], dir: -1 }, x: { axis: 0, layers: [-1, 0, 1], dir: 1 },
  U: { axis: 1, layers: [1], dir: 1 }, D: { axis: 1, layers: [-1], dir: -1 }, E: { axis: 1, layers: [0], dir: -1 },
  u: { axis: 1, layers: [0, 1], dir: 1 }, d: { axis: 1, layers: [-1, 0], dir: -1 }, y: { axis: 1, layers: [-1, 0, 1], dir: 1 },
  F: { axis: 2, layers: [1], dir: 1 }, B: { axis: 2, layers: [-1], dir: -1 }, S: { axis: 2, layers: [0], dir: 1 },
  f: { axis: 2, layers: [0, 1], dir: 1 }, b: { axis: 2, layers: [-1, 0], dir: -1 }, z: { axis: 2, layers: [-1, 0, 1], dir: 1 },
};

/** Signed rotation angle (radians) of a whole move; clockwise = negative about +axis. */
export function moveAngle(move: Move): number {
  const q = move.amount === 2 ? 2 : move.amount;
  return -SPECS[move.family].dir * q * (Math.PI / 2);
}

export function moveAxis(move: Move): 0 | 1 | 2 {
  return SPECS[move.family].axis;
}

export function inLayer(move: Move, pos: Vec3): boolean {
  const s = SPECS[move.family];
  return s.layers.includes(Math.round(pos[s.axis]));
}

const round3 = (v: Vec3): Vec3 => [Math.round(v[0]), Math.round(v[1]), Math.round(v[2])];

export function applyMove(cube: CubeModel, move: Move): CubeModel {
  const r = axisRotation(moveAxis(move), moveAngle(move)).map(Math.round);
  return {
    stickers: cube.stickers,
    cubies: cube.cubies.map((c) =>
      inLayer(move, c.pos) ? { home: c.home, pos: round3(mulVec(r, c.pos)), rot: mulMat(r, c.rot).map(Math.round) } : c,
    ),
  };
}

export function applyMoves(cube: CubeModel, moves: readonly Move[]): CubeModel {
  return moves.reduce(applyMove, cube);
}

export function isSolvedModel(cube: CubeModel): boolean {
  // Solved up to a whole-cube rotation: every cubie has the same orientation and pos = rot * home.
  const r0 = cube.cubies[0]!.rot;
  return cube.cubies.every((c) => {
    const p = mulVec(r0, c.home);
    return c.rot.every((v, i) => v === r0[i]) && p.every((v, i) => Math.round(v) === c.pos[i]);
  });
}
