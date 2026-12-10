import { describe, expect, it } from 'vitest';
import { canonicalTurn, FACE_NORMALS, faceAxes, faceQuad, facing, fitCube, fitTurn, lineScore, project, rotDistance, rotVec, toFitImage, type CubePose } from '../src/cubeFit.js';
import { axisRotation, mulMat } from '../src/sim/math.js';

const W = 240, H = 180;
const COLOURS: [number, number, number][] = [[240, 240, 240], [250, 210, 0], [0, 170, 60], [0, 70, 220], [210, 10, 20], [255, 110, 0]];

/**
 * A cube drawn from `pose`: each visible sticker a flat colour (pseudo-random), black between pieces, grey
 * background. With pose.turn, stickers of the turning slab are drawn last from the rotated pose (painter's
 * order, good enough for a top layer seen from above).
 */
function draw(pose: CubePose): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4).fill(90);
  const tn = pose.turn;
  const turned: CubePose | null = tn ? { R: mulMat(pose.R, axisRotation(tn.axis, tn.angle)), t: pose.t, f: pose.f } : null;
  for (const pass of tn ? [false, true] : [false]) paint(pass ? turned! : pose, pass);
  return px;
  function paint(p: CubePose, slab: boolean) {
    let k = 7;
    for (const n of Object.values(FACE_NORMALS)) {
      if (facing(p, n) <= 0) continue;
      const [a, b] = faceAxes(n);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const col = COLOURS[(k = (k * 31 + 11) % 97) % 6]!;
        if (tn) {
          const c = 1 * n[tn.axis] + i * a[tn.axis] + j * b[tn.axis];  // cubie coordinate along the turn axis
          if ((c > tn.lo && c < tn.hi) !== slab) continue;
        }
        // Fill by sampling the face plane densely: body black, sticker inset 0.42 of a cubie.
        for (let u = -0.5; u <= 0.5; u += 0.01) for (let v = -0.5; v <= 0.5; v += 0.01) {
          const q = project(p, [1.5 * n[0] + (i + u) * a[0] + (j + v) * b[0], 1.5 * n[1] + (i + u) * a[1] + (j + v) * b[1], 1.5 * n[2] + (i + u) * a[2] + (j + v) * b[2]], W, H);
          const x = Math.round(q[0]), y = Math.round(q[1]);
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const c: [number, number, number] = Math.abs(u) < 0.42 && Math.abs(v) < 0.42 ? col : [10, 10, 10];
          px.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
        }
      }
    }
  }
}

describe('cube pose by line fitting', () => {
  const truth: CubePose = { R: mulMat(rotVec([0.15, 0.6, 0]), rotVec([0.55, 0, 0])), t: [0.4, -0.3, -14], f: 220 };
  const img = toFitImage(draw(truth), W, H);
  // Symmetry-blind error: for each visible face of the truth, distance to the nearest face outline of the fit
  // (a cube turned 90 degrees looks the same), worst corner, pixels.
  const quads = (p: CubePose) => Object.values(FACE_NORMALS).filter((n) => facing(p, n) > 0.1).map((n) => faceQuad(p, n, W, H));
  const err = (p: CubePose) => Math.max(...quads(truth).map((q) => Math.min(...quads(p).map((m) => Math.min(...[0, 1, 2, 3].map((s) =>
    Math.max(...q.map((c, k) => Math.hypot(c[0] - m[(k + s) % 4]![0], c[1] - m[(k + s) % 4]![1])))))))));

  it('scores the true pose above shifted, rotated and resized ones', () => {
    const s = lineScore(img, truth);
    for (const d of [rotVec([0, 0, 0.3]), rotVec([0.2, 0, 0])]) expect(lineScore(img, { ...truth, R: mulMat(d, truth.R) })).toBeLessThan(s);
    expect(lineScore(img, { ...truth, t: [truth.t[0] + 0.5, truth.t[1], truth.t[2]] })).toBeLessThan(s);
    expect(lineScore(img, { ...truth, t: [truth.t[0] * 1.25, truth.t[1] * 1.25, truth.t[2] * 1.25] })).toBeLessThan(s);
  });

  it('recovers the pose from a start that is off by ~13 degrees, a third of a cubie and 10% in size at once', () => {
    const start: CubePose = { R: mulMat(rotVec([0.12, -0.15, 0.1]), truth.R), t: [truth.t[0] + 0.35, truth.t[1] - 0.3, truth.t[2] * 1.1], f: truth.f };
    const fit = fitCube(img, [start], { fitFocal: false });
    expect(err(start)).toBeGreaterThan(8);
    expect(err(fit.pose)).toBeLessThan(2);
  });

  it('keeps lineScore values (regression: the block refactor of 2026-10-13 left them unchanged)', () => {
    expect(lineScore(img, truth)).toBeCloseTo(0.3443954060862512, 6);
    expect(lineScore(img, { ...truth, R: mulMat(rotVec([0, 0, 0.3]), truth.R) })).toBeCloseTo(0.02080563547737011, 6);
    expect(lineScore(img, { ...truth, turn: { axis: 1, lo: 0.5, hi: 1.5, angle: 0.4 } })).toBeCloseTo(0.22990728216361503, 6);
    expect(lineScore(img, truth, { cells: 0, perCell: 2 })).toBeCloseTo(0.43927038905382376, 6);
  });

  // Seen from above-front (U, F and L in view). The drawing paints the turned slab over the rest and shows no
  // dark core where a layer has turned away, so it is only fair to layers that turn towards the camera.
  const body: CubePose = { R: mulMat(rotVec([0.6, 0, 0]), rotVec([0, 0.5, 0])), t: [0, 0, -14], f: 220 };
  const turned = (axis: 0 | 1 | 2, lo: number, hi: number, angle: number) => fitTurn(toFitImage(draw({ ...body, turn: { axis, lo, hi, angle } }), W, H), body);

  it('finds U and F turns in either direction, with the angle to ~2 degrees', () => {
    for (const [axis, lo, hi, angle] of [[1, 0.5, 1.5, -0.3], [2, 0.5, 1.5, 0.3], [2, 0.5, 1.5, -0.25]] as const) {
      const r = turned(axis, lo, hi, angle);
      expect(r.pose.turn).toMatchObject({ axis, lo, hi });
      expect(Math.abs(r.pose.turn!.angle - angle)).toBeLessThan(0.04);
      expect(r.score - r.still).toBeGreaterThan(0.05);
      expect(rotDistance(r.pose.R, body.R)).toBeLessThan(0.05);
    }
  });

  it('canonicalTurn describes the same cube (equal scores, larger block as body)', () => {
    for (const tn of [{ axis: 1, lo: -0.5, hi: 1.5, angle: 0.3 }, { axis: 0, lo: -1.5, hi: 0.5, angle: -0.5 }, { axis: 2, lo: -0.5, hi: 1.5, angle: 0.2 }] as const) {
      const p = { ...truth, turn: { ...tn } };
      const c = canonicalTurn(p);
      expect(c.turn!.hi - c.turn!.lo).toBe(1);
      expect(lineScore(img, c)).toBeCloseTo(lineScore(img, p), 12);
    }
    const single = { ...truth, turn: { axis: 1 as const, lo: 0.5, hi: 1.5, angle: 0.3 } };
    expect(canonicalTurn(single)).toBe(single);
  });

  it('shows almost no gain on a still cube', () => {
    const r = fitTurn(img, truth);
    expect(r.score - r.still).toBeLessThan(0.005);
  });

  // Known gaps (2026-10-15): the layers are grouped wrongly (R -0.3 reads as r, M as M + R against L, a wide u
  // as U alone). Not the drawing: lineScore scores the true turn higher in each case (R 0.392 vs 0.331 found,
  // M 0.458 vs 0.337, wide u 0.392 vs 0.347), so the search misses it. R +0.3 is found. it.fails: these start
  // failing (i.e. the test reports) when the search gets them right.
  it.fails('known gap: an R turn is found as R', () => {
    expect(turned(0, 0.5, 1.5, -0.3).pose.turn).toMatchObject({ axis: 0, lo: 0.5, hi: 1.5 });
  });
  it.fails('known gap: an M turn is found as M', () => {
    expect(turned(0, -0.5, 0.5, 0.3).pose.turn).toMatchObject({ axis: 0, lo: -0.5, hi: 0.5 });
  });
  it.fails('known gap: a wide u turn is found in canonical form (D the other way, body with U + E)', () => {
    const r = turned(1, -0.5, 1.5, 0.3);
    expect(r.pose.turn).toMatchObject({ axis: 1, lo: -1.5, hi: -0.5 });
    expect(Math.abs(r.pose.turn!.angle + 0.3)).toBeLessThan(0.04);
  });

  it('finds a turning layer and its angle on top of the body pose', () => {
    // Seen from above-front so U is in view; U turned by 0.35 rad (20 degrees).
    const body: CubePose = { R: mulMat(rotVec([0.6, 0, 0]), rotVec([0, 0.5, 0])), t: [0, 0, -14], f: 220 };
    const turned = toFitImage(draw({ ...body, turn: { axis: 1, lo: 0.5, hi: 1.5, angle: 0.35 } }), W, H);
    const r = fitTurn(turned, body);
    expect(r.pose.turn).toMatchObject({ axis: 1, lo: 0.5, hi: 1.5 });
    expect(Math.abs(r.pose.turn!.angle - 0.35)).toBeLessThan(0.05);
    expect(r.score).toBeGreaterThan(r.still);
    // An unturned cube: any turn found is (nearly) a quarter turn away, i.e. no visible turn.
    const still = fitTurn(img, truth);
    expect(Math.abs(still.pose.turn!.angle)).toBeLessThan(0.05);
  });
});
