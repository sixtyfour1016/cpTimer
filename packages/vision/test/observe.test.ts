import { describe, expect, it } from 'vitest';
import { WCA_SCHEME } from '@cube/contracts';
import { calibrate, defaultCalibration, observe, observeDetailed } from '../src/index.js';
import { applyMoves, solvedCube } from '../src/sim/cube.js';
import { axisRotation, mulMat } from '../src/sim/math.js';
import { render, type Scene } from '../src/sim/render.js';
import { calibrationFrames, solveSequence } from '../src/sim/scenes.js';
import { emptyTally, score } from '../src/sim/metrics.js';

const moves = (s: string) => s.split(' ').map((t) => ({ family: t[0] as 'R', amount: (t.endsWith("'") ? -1 : t.endsWith('2') ? 2 : 1) as 1 }));

function scene(extra: Partial<Scene> = {}): Scene {
  return {
    width: 640, height: 480, focal: 600, cube: applyMoves(solvedCube(WCA_SCHEME), moves("R U F' L2 D B'")),
    rot: mulMat(axisRotation(0, 0.45), axisRotation(1, -0.35)), pos: [0, 0, -14],
    light: { dir: [0.3, 0.7, 0.6], ambient: 0.45, diffuse: 0.6, tint: [1, 1, 1], exposure: 1.1 },
    background: { kind: 'solid', color: [0.25, 0.22, 0.2] }, hands: [], stickerHalf: 0.43, body: [0.012, 0.012, 0.014],
    noise: 2, blur: 0, seed: 3, ...extra,
  };
}

describe('observe on single frames', () => {
  it('fits a sticker grid from typed model landmarks even when the pixels give no lattice', () => {
    const frame = { width: 144, height: 144, data: new Uint8ClampedArray(144 * 144 * 4) };
    const project = (u: number, v: number) => [30 + 24*u + 3*v, 30 + 2*u + 24*v] as const;
    const landmarks = Array.from({ length: 16 }, (_, i) => {
      const u=i%4, v=i>>2, edge=(a: number) => a===0 || a===3;
      const [x,y]=project(u,v);
      return { x,y,kind:(2-Number(edge(u))-Number(edge(v))) as 0|1|2,confidence:.95 };
    }).filter((_,i)=>![0,3,7,15].includes(i));
    const points = Array.from({length: 9}, (_,i) => {
      const [x,y]=project(i%3+.5,(i/3|0)+.5); return {x,y,color:'R' as const,confidence:.95};
    });
    expect(observeDetailed(frame,0,0,defaultCalibration(),{stickerPoints:points}).obs.cubeFound).toBe(false);
    const recovered=observeDetailed(frame,0,0,defaultCalibration(),{stickerPoints:points,landmarks});
    expect(recovered.obs.cubeFound).toBe(true);
    expect(recovered.obs.sides.flatMap(s=>s.stickers).filter(s=>s.color==='R')).toHaveLength(9);
    expect(observeDetailed(frame,0,0,defaultCalibration(),{stickerPoints:points,landmarks:landmarks.slice(0,3)}).obs.cubeFound).toBe(false);
  });
  it('uses only supplied model points when requested, leaving other fitted cells blank', () => {
    const { frame, truth } = render(scene());
    const calibration = defaultCalibration();
    const baseline = observeDetailed(frame, 0, 0, calibration);
    const side = baseline.obs.sides[0]!.side;
    const [x, y] = baseline.debug.points[0]![4]!;
    const color = truth.sides[side]![4]!;
    const model = observeDetailed(frame, 0, 0, calibration, { stickerPoints: [{ x, y, color, confidence: .96 }] }).obs;
    expect(model.sides.map(s => s.side)).toEqual(baseline.obs.sides.map(s => s.side));
    expect(model.sides.flatMap(s => s.stickers).filter(p => p.color)).toEqual([{ color, confidence: .96 }]);
    expect(model.sides[0]!.stickers[4]!.color).toBe(color);
  });
  it('reads every visible sticker of a clean frame, with the right sides', () => {
    const { frame, truth } = render(scene());
    const obs = observe(frame, 0, 0, defaultCalibration());
    expect(obs.cubeFound).toBe(true);
    expect(Object.fromEntries(obs.sides.map((s) => [s.side, s.stickers.map((r) => r.color)]))).toEqual(truth.sides);
    expect(obs.midTurn).toBe(false);
  });

  it('reports stickers under a hand as null rather than guessing', () => {
    const { frame, truth } = render(scene({ hands: [{ p0: [240, 480], p1: [300, 250], r: 28, color: [0.7, 0.42, 0.3] }] }));
    const obs = observe(frame, 0, 0, defaultCalibration());
    for (const s of obs.sides) {
      s.stickers.forEach((r, i) => {
        if (r.color) expect(r.color).toBe(truth.sides[s.side]![i]);
      });
    }
    expect(obs.sides.flatMap((s) => s.stickers).some((r) => r.color === null)).toBe(true);
  });

  it('finds nothing in a frame without a cube', () => {
    const { frame } = render(scene({ pos: [0, 0, 50] }));
    expect(observe(frame, 0, 0, defaultCalibration()).cubeFound).toBe(false);
  });

  it('flags a layer caught mid-turn', () => {
    const { frame } = render(scene({ turn: { move: moves('U')[0]!, fraction: 0.4 } }));
    expect(observe(frame, 0, 0, defaultCalibration()).midTurn).toBe(true);
  });
});

describe('calibrate', () => {
  it('recovers six distinct centroids that classify the calibration scene correctly', () => {
    const cal = calibrate(calibrationFrames(42));
    const labs = Object.values(cal.centroids);
    for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) {
      const d = Math.hypot(...labs[i]!.map((v, k) => v - labs[j]![k]!));
      expect(d).toBeGreaterThan(15);
    }
    expect(cal.centroids.W[0]).toBeGreaterThan(cal.centroids.B[0]);
    expect(cal.centroids.Y[2]).toBeGreaterThan(50);
    expect(cal.centroids.B[2]).toBeLessThan(-30);
  });
});

describe('observe on solve-like sequences (small regression set)', () => {
  it('meets the acceptance bars on 4 sequences', () => {
    const t = emptyTally();
    for (const seed of [101, 102, 103, 104]) {
      const cal = calibrate(calibrationFrames(seed));
      for (const f of solveSequence(seed, { frames: 12, fps: 6 })) {
        if (!f.truth.midTurn) score(t, observe(f.frame, f.tMs, f.index, cal), f.truth);
      }
    }
    expect(t.frames).toBeGreaterThan(20);
    expect(t.found / t.frames).toBeGreaterThanOrEqual(0.95);
    expect(t.sideCorrect / t.found).toBeGreaterThanOrEqual(0.95);
    expect(t.correct / t.coloured).toBeGreaterThanOrEqual(0.97);
    expect(t.confidentWrong / t.coloured).toBeLessThan(0.01);
  }, 60_000);
});
