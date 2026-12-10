import { describe, expect, it } from 'vitest';
import type { Move, MoveFamily, TimedMove } from '@cube/contracts';
import { applyMove, formatAlg, invertAlg, parseAlg } from '@cube/engine';
import { stateAt } from '../src/cube3d/state.js';
import {
  FACE_NORMAL,
  FACE_ORDER,
  faceOfNormal,
  faceletIndex,
  moveGeometry,
  outerFaces,
  rotateVec,
  turnsCubie,
  type Vec,
} from '../src/cube3d/geometry.js';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const tm = (move: string, startMs: number, endMs: number): TimedMove => ({
  move: parseAlg(move)[0]!, startMs, endMs, confidence: 1,
});

describe('stateAt', () => {
  const scramble = "R U R' U' F2 D L' B x";
  const inv = formatAlg(invertAlg(parseAlg(scramble)));
  const solving = parseAlg(inv).map((m, i) => ({ move: m, startMs: 100 + i * 100, endMs: 180 + i * 100, confidence: 1 }));

  it('is the scrambled state before any move and solved after all', () => {
    let s = SOLVED;
    for (const m of parseAlg(scramble)) s = applyMove(s, m);
    const before = stateAt(scramble, solving, 0);
    expect(before.facelets).toBe(s);
    expect(before.turning).toBeNull();
    const after = stateAt(scramble, solving, 1e6);
    expect(after.facelets).toBe(SOLVED);
    expect(after.turning).toBeNull();
  });

  it('reports a mid-move with progress in (0,1) and the state before it', () => {
    const k = 3;
    const mid = (solving[k]!.startMs + solving[k]!.endMs) / 2;
    const r = stateAt(scramble, solving, mid);
    expect(r.turning?.move).toEqual(solving[k]!.move);
    expect(r.turning!.progress).toBeGreaterThan(0);
    expect(r.turning!.progress).toBeLessThan(1);
    expect(r.facelets).toBe(stateAt(scramble, solving, solving[k - 1]!.endMs).facelets);
    expect(stateAt(scramble, solving, solving[k]!.startMs).turning).toBeNull();
  });

  it('applies zero-duration rotations instantly', () => {
    const moves = [tm('x', 0, 0), tm('R', 500, 600)];
    expect(stateAt('', moves, 0).facelets).toBe(applyMove(SOLVED, parseAlg('x')[0]!));
    expect(stateAt('', moves, 0).turning).toBeNull();
    expect(stateAt('', moves, 550).turning?.move.family).toBe('R');
  });
});

describe('geometry', () => {
  it('maps every slot/face to a unique facelet index', () => {
    const seen = new Set<number>();
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      for (const f of outerFaces([x, y, z])) seen.add(faceletIndex([x, y, z], f));
    }
    expect(seen.size).toBe(54);
  });

  it('counts turned cubies per family', () => {
    const count = (alg: string) => {
      const g = moveGeometry(parseAlg(alg)[0]!);
      let n = 0;
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        if (turnsCubie(g, [x, y, z])) n++;
      }
      return n;
    };
    expect(count('R')).toBe(9);
    expect(count('M')).toBe(9);
    expect(count('r')).toBe(18);
    expect(count('x')).toBe(27);
    expect(moveGeometry(parseAlg("R'")[0]!).angle).toBe(90);
    expect(moveGeometry(parseAlg('U2')[0]!).angle).toBe(-180);
  });

  it('matches the engine for every family and amount', () => {
    const families = 'UDRLFBudrlfbMESxyz'.split('') as MoveFamily[];
    for (const family of families) for (const amount of [1, -1, 2] as const) {
      const move: Move = { family, amount };
      const geo = moveGeometry(move);
      const after = applyMove(SOLVED, move);
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
        const pos: Vec = [x, y, z];
        for (const face of outerFaces(pos)) {
          let p = pos;
          let n = FACE_NORMAL[face];
          if (turnsCubie(geo, pos)) {
            p = rotateVec(pos, geo.axis, geo.angle);
            n = rotateVec(n, geo.axis, geo.angle);
          }
          expect(after[faceletIndex(p, faceOfNormal(n))], `${family}${amount}`).toBe(face);
        }
      }
    }
    expect(FACE_ORDER.join('')).toBe('URFDLB');
  });
});

describe('piece shapes', () => {
  it('meshes each piece type with six face groups, in bounds, unit normals', async () => {
    const { meshPiece, PIECE_HALF } = await import('../src/cube3d/pieces.js');
    for (const type of ['corner', 'edge', 'centre'] as const) {
      const g = meshPiece(type);
      expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1, 2, 3, 4, 5]);
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      expect(g.index!.count / 3).toBeLessThan(12000);
      for (let i = 0; i < p.count; i++) {
        for (const a of [p.getX(i), p.getY(i), p.getZ(i)]) expect(Math.abs(a)).toBeLessThanOrEqual(PIECE_HALF + 1e-3);
        expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
      }
      g.computeBoundingBox();
      expect(g.boundingBox!.max.x).toBeGreaterThan(PIECE_HALF - 0.02);
    }
  });

  it('rounds big where pieces meet and small on the cube outside', async () => {
    const { pieceSdf } = await import('../src/cube3d/pieces.js');
    const corner = pieceSdf('corner');
    // the cube's own vertex stays crisp, the inner junction corner is cut away
    expect(corner(0.45, 0.45, 0.45)).toBeLessThan(0);
    expect(corner(-0.47, -0.47, 0)).toBeGreaterThan(0);
    const centre = pieceSdf('centre');
    expect(centre(0.47, 0.47, 0.2)).toBeGreaterThan(0);
    expect(centre(0, 0, 0.48)).toBeLessThan(0);
  });

  it('finds a rotation for every slot', async () => {
    const { slotRotation } = await import('../src/cube3d/pieces.js');
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      if (x || y || z) expect(slotRotation([x, y, z])).toHaveLength(9);
    }
  });
});

describe('fitDistance', () => {
  it('fits by the narrower side and never clips', async () => {
    const { fitDistance, FIT_RADIUS } = await import('../src/cube3d/scene.js');
    const sq = fitDistance(1, 28);
    expect(sq * Math.sin((14 * Math.PI) / 180)).toBeCloseTo(FIT_RADIUS, 6);
    expect(fitDistance(4, 28)).toBeCloseTo(sq, 6); // wide: height decides
    expect(fitDistance(0.5, 28)).toBeGreaterThan(sq); // tall: width decides, camera backs off
    expect(fitDistance(0.5, 28) * Math.tan((14 * Math.PI) / 180) * 0.5).toBeGreaterThanOrEqual(FIT_RADIUS * 0.95);
  });
});

describe('growTile', () => {
  it('scales in the tile plane about its own middle and leaves the height alone', async () => {
    const { BufferGeometry, Float32BufferAttribute } = await import('three');
    const { growTile } = await import('../src/cube3d/scene.js');
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-0.5, 0.4, 0.1, 0.3, 0.45, 0.5, 0.3, 0.4, -0.3], 3));
    growTile(g, 1, 1.1);
    const p = g.getAttribute('position');
    expect(p.getX(0)).toBeCloseTo(-0.1 - 0.4 * 1.1, 6);
    expect([p.getY(0), p.getY(1)]).toEqual([expect.closeTo(0.4, 6), expect.closeTo(0.45, 6)]);
    expect(p.getZ(1)).toBeCloseTo(0.1 + 0.4 * 1.1, 6);
  });
});

describe('centre cap', () => {
  /** A stand-in for the model tile: two superellipse rings, top (0.481, half-width 0.432) and rim (0.445, 0.482). */
  async function model() {
    const { BufferGeometry, Float32BufferAttribute } = await import('three');
    const { centreTileGeometry, centreDent, TILE_TOP_FOR_TESTS } = await import('../src/cube3d/scene.js');
    const pts: number[] = [];
    const ring = (half: number, y: number, n: number) => {
      for (let k = 0; k < 36; k++) {
        const th = ((k + 0.5) / 36) * Math.PI * 2;
        const c = Math.cos(th), s = Math.sin(th);
        const r = half / Math.pow(Math.abs(c) ** n + Math.abs(s) ** n, 1 / n);
        pts.push(r * c, y, r * s);
      }
    };
    ring(0.432, 0.481, 6);
    ring(0.482, 0.445, 5);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    return { g, centreTileGeometry, centreDent, top: TILE_TOP_FOR_TESTS };
  }
  it('keeps the circle flat at tile height and sinks the diagonal corners most', async () => {
    const { g, centreTileGeometry, top } = await model();
    const p = centreTileGeometry(g, 'U').getAttribute('position');
    let flatMin = Infinity, flatMax = -Infinity, corner = Infinity, mid = Infinity, ext = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      ext = Math.max(ext, Math.abs(x));
      if (Math.hypot(x, z) < 0.42) { flatMin = Math.min(flatMin, y); flatMax = Math.max(flatMax, y); }
      if (Math.abs(Math.abs(x) - Math.abs(z)) < 0.02 && Math.hypot(x, z) > 0.5) corner = Math.min(corner, y);
      if (Math.abs(z) < 0.02 && Math.abs(x) > 0.4) mid = Math.min(mid, y);
    }
    expect(flatMin).toBeCloseTo(top, 5);
    expect(flatMax).toBeCloseTo(top, 5);
    expect(ext).toBeCloseTo(0.482, 2); // footprint unchanged
    // lowest at the corners (rim sits TILE_IN..top, lowered by up to the dent), far less mid-side
    const cornerDip = 0.445 - corner;
    const midDip = 0.445 - mid;
    expect(cornerDip).toBeGreaterThan(0.025);
    expect(cornerDip).toBeLessThan(0.036);
    expect(midDip).toBeLessThan(cornerDip * 0.4);
  });
  it('has one smooth dip profile', async () => {
    const { centreDent } = await model();
    expect(centreDent(0.3)).toBe(0);
    expect(centreDent(0.575)).toBeCloseTo(0.03, 5);
    expect(centreDent(0.482)).toBeLessThan(0.35 * 0.03);
  });
  it('lowers the dark body under the corners and keeps it under the tile surface', async () => {
    const { BoxGeometry } = await import('three');
    const { centreBodyGeometry, centreTileGeometry } = await import('../src/cube3d/scene.js');
    const { g } = await model();
    const tile = centreTileGeometry(g, 'U').getAttribute('position');
    // tile surface height by (x,z) cell
    const surf = new Map<string, number>();
    const key = (x: number, z: number) => `${Math.round(x / 0.04)},${Math.round(z / 0.04)}`;
    for (let i = 0; i < tile.count; i++) {
      const k = key(tile.getX(i), tile.getZ(i));
      surf.set(k, Math.max(surf.get(k) ?? -Infinity, tile.getY(i)));
    }
    const box = new BoxGeometry(0.964, 0.75, 0.964);
    box.translate(0, 0.445 - 0.375, 0);
    const body = centreBodyGeometry(box, 'U').getAttribute('position');
    let cornerTop = -Infinity, centreTop = -Infinity;
    for (let i = 0; i < body.count; i++) {
      const x = body.getX(i), y = body.getY(i), z = body.getZ(i);
      if (Math.abs(x) > 0.46 && Math.abs(z) > 0.46) cornerTop = Math.max(cornerTop, y);
      if (Math.hypot(x, z) < 0.3) centreTop = Math.max(centreTop, y);
      const st = surf.get(key(x, z));
      if (st !== undefined) expect(y).toBeLessThanOrEqual(st + 1e-6);
    }
    expect(centreTop).toBeCloseTo(0.445, 4);
    expect(cornerTop).toBeLessThan(0.445 - 0.025);
  });
});
