/**
 * Frame to FrameObservation:
 *   1. Lab image at half resolution, sticker-like blobs (blobs.ts).
 *   2. 3x3 lattice per visible face (lattice.ts).
 *   3. Pose: the faces' lattice steps are projections of the cube's three axes.
 *      Orthographic recovery gives the rotation up to a depth flip, which the
 *      face-centre offsets from the cube centre resolve. Each face then gets a
 *      camera-relative side and a reading order.
 *   4. Sample every sticker at full resolution and classify it.
 */
import type { Calibration, FrameObservation, RawFrame, SideReading, StickerReading, ViewSide } from '@cube/contracts';
import { crossesGap, elongation, findBlobs, labImage, shapeRatio, type Blob } from './blobs.js';
import { classify, COLORS, defaultCalibration, labDistance, rgbToLab, SKIN_LAB, type Lab } from './colour.js';
import { applyH, findFaces, fitHomography, invertH, jacobian, type FaceFit, type Homography } from './lattice.js';
import { refineFace, REFINER_COLOURS, type FaceRefinerModel } from './refiner/faceRefiner.js';
import { detectFaces, type FaceDetectorModel } from './refiner/faceDetector.js';
import { cellOf, mul3, sideOf, snapRotation } from './sides.js';
import { assignStickerPoints, type StickerPoint, type StickerQuad } from './weighted-stickers.js';
import { fitLandmarkFace, type GridLandmark } from './landmark-grid.js';

type V2 = [number, number];

const SCALE = 2;

export interface ObserveDebug {
  blobs: Blob[];
  candidates: Blob[];
  faces: FaceFit[];
  /** Sampled Lab of every sticker, per reported side (null where it could not be sampled). */
  samples: (Lab | null)[][];
  /** Full-resolution image position of every sticker sample, per reported side. */
  points: [number, number][][];
  /** With a refiner: the accepted face outlines (image pixels), to pass as `track` to the next frame. */
  quads: [number, number][][];
}

export interface ObserveOptions {
  /** If provided, emit only these independently detected colours in the fitted cells. */
  stickerPoints?: readonly StickerPoint[];
  /** Typed model landmarks, used to recover a face when the pixel fit is empty. */
  landmarks?: readonly GridLandmark[];
  /** Max colour distance for a blob to count as a sticker candidate. */
  gate?: number;
  /**
   * Minimum share of a candidate's outline bordering plastic or a gap. 0.5 rejects
   * patterned backgrounds; stickerless cubes whose tiles touch need it lower (~0.15).
   */
  minGapBorder?: number;
  /** Find sticker gaps at full resolution (slower). */
  fullResGaps?: boolean;
  /** Threshold on a row/column's slide for flagging mid-turn (lattice units). */
  lineShift?: number;
  /** Drop faces whose normal is this close to edge-on (|n_z| below it): too foreshortened to read reliably. */
  minFacing?: number;
  /** Which mid-turn cues to use. Default: only the row/column slide, the one cue with few false alarms. */
  midTurnCues?: { stray?: boolean; misaligned?: boolean; shift?: boolean };
  /**
   * Learned face refiner (src/refiner): each lattice face is refined twice, dropped when the
   * model says it is not a face (below `refinerMinFace`, default 0.5), and its sticker colours
   * come from the model instead of nearest-centroid classification.
   */
  refiner?: FaceRefinerModel;
  refinerMinFace?: number;
  /** With a refiner: propose the neighbours of each kept face across its edges (default true). */
  refinerGrow?: boolean;
  /**
   * With a refiner: face outlines from recent frames (image pixels, lattice corner order, as in
   * `ObserveDebug.quads`). Each is refined on this frame and kept if the model scores it at least
   * `trackMinFace` (default 0.8), so a face the blob detector misses (blur, fingers) is still read.
   */
  track?: [number, number][][];
  trackMinFace?: number;
  /**
   * With a refiner: a whole-frame face detector (src/refiner/faceDetector.ts) whose proposals are
   * refined and kept like tracked faces (score >= trackMinFace). Finds faces the blob detector misses.
   */
  detector?: FaceDetectorModel;
  /** Detector score for a proposal (default 0.3). */
  detectMin?: number;
  /** Also propose each detection scaled about its centre by these factors (default [1]). */
  detectScales?: number[];
}

const LATTICE_CORNERS: V2[] = [[-0.5, -0.5], [2.5, -0.5], [2.5, 2.5], [-0.5, 2.5]];
const GROWN_MIN_FACE = 0.85;

/** Refine lattice faces with the learned model; returns the kept faces and their colour probabilities by lattice cell. */
function refineFits(frame: RawFrame, faces: FaceFit[], model: FaceRefinerModel, minFace: number, grow: boolean, tracked: V2[][] = [], trackMinFace = 0.8): { fits: FaceFit[]; colours: Map<FaceFit, number[][]>; quads: V2[][] } {
  const fits: FaceFit[] = [];
  const colours = new Map<FaceFit, number[][]>();
  const centres: V2[] = [];
  const quads: V2[][] = [];
  const refineQuad = (quad: V2[]) => {
    let r = null;
    for (let k = 0; k < 2; k++) {
      r = refineFace(model, frame, quad);
      if (!r) break;
      quad = r.quad;
    }
    return r;
  };
  const accept = (quad: V2[], r: { face: number; colours: number[][] }, inliers: FaceFit['inliers']): boolean => {
    if (r.face < minFace) return false;
    const H = fitHomography(quad.map(([x, y], i) => ({ u: LATTICE_CORNERS[i]![0], v: LATTICE_CORNERS[i]![1], x: x / SCALE, y: y / SCALE })));
    if (!H) return false;
    // Two proposals can converge on the same face.
    const c = applyH(H, 1, 1);
    const pitch = Math.hypot(quad[1]![0] - quad[0]![0], quad[1]![1] - quad[0]![1]) / 3 / SCALE;
    if (centres.some((q) => Math.hypot(q[0] - c[0], q[1] - c[1]) < pitch)) return false;
    centres.push(c);
    quads.push(quad);
    const refined: FaceFit = { H, inliers, fixed: true };
    fits.push(refined);
    colours.set(refined, r.colours);
    return true;
  };
  for (const fit of faces) {
    const quad0 = LATTICE_CORNERS.map(([u, v]) => { const [x, y] = applyH(fit.H, u, v); return [x * SCALE, y * SCALE] as V2; });
    const r = refineQuad(quad0);
    if (r) accept(r.quad, r, fit.inliers);
  }
  // Faces seen on recent frames: the outline moves little between frames, well within what the refiner corrects.
  for (const q of tracked) {
    const r = refineQuad(q);
    if (r && r.face >= Math.max(minFace, trackMinFace)) accept(r.quad, r, []);
  }
  if (!grow) return { fits, colours, quads };
  // Neighbours: across each edge of a kept face, try a few depths; keep the best if it looks like a face.
  const area = (q: V2[]) => q.reduce((a, p, i) => a + p[0] * q[(i + 1) % 4]![1] - q[(i + 1) % 4]![0] * p[1], 0);
  for (let f = 0; f < quads.length && quads.length < 3; f++) {
    const q = quads[f]!;
    const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
    for (let e = 0; e < 4 && quads.length < 3; e++) {
      const A = q[e]!, B = q[(e + 1) % 4]!;
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
      let nx = -(B[1] - A[1]) / L, ny = (B[0] - A[0]) / L;
      if ((A[0] - cx) * nx + (A[1] - cy) * ny < 0) { nx = -nx; ny = -ny; }
      let best: { r: ReturnType<typeof refineFace>; quad: V2[] } | null = null;
      for (const depth of [0.5, 0.9, 1.5]) {
        const d: V2 = [nx * depth * L, ny * depth * L];
        let cand: V2[] = [A, B, [B[0] + d[0], B[1] + d[1]], [A[0] + d[0], A[1] + d[1]]];
        // Same corner handedness as the training data (the parent's).
        if (Math.sign(area(cand)) !== Math.sign(area(q))) cand = [A, [A[0] + d[0], A[1] + d[1]], [B[0] + d[0], B[1] + d[1]], B];
        const r = refineFace(model, frame, cand);
        if (r && (!best || r.face > best.r!.face)) best = { r, quad: cand };
      }
      if (!best || best.r!.face < 0.6) continue;
      const r = refineQuad(best.r!.quad);
      // Grown faces have no detector support: hold them to a higher bar.
      if (r && r.face >= GROWN_MIN_FACE) accept(r.quad, r, []);
    }
  }
  return { fits, colours, quads };
}

/** Blobs that could be stickers: right size and shape, colour near some centroid. */
export function stickerCandidates(blobs: Blob[], calibration: Calibration, imageArea: number, gate = 30, minGapBorder = 0.5): Blob[] {
  return blobs.filter((b) => {
    if (b.area < 6 || b.area > imageArea / 25) return false;
    if (shapeRatio(b) > 1.3 || elongation(b) > 10) return false;
    if (b.gapBorder < minGapBorder) return false;
    const c = classify(b.lab, calibration, gate);
    return c.color !== null;
  });
}

interface PlacedFace {
  fit: FaceFit;
  /** The input fit and the lattice shift applied to it (cell (u, v) here is (u - du, v - dv) there). */
  src: FaceFit;
  shift: V2;
  side: ViewSide;
  /** Lattice (u, v) for each grid cell of the side, row-major. */
  cells: V2[];
  score: number;
  /** |n_z|: 1 = facing the camera, 0 = edge-on. */
  facing: number;
}

const len = (p: V2) => Math.hypot(p[0], p[1]);
const crossN = (p: V2, q: V2) => (p[0] * q[1] - p[1] * q[0]) / (len(p) * len(q));

/** Lattice steps at the face centre, in y-up image coordinates. */
function steps(H: Homography): [V2, V2] {
  const [ju, jv] = jacobian(H, 1, 1);
  return [[ju[0], -ju[1]], [jv[0], -jv[1]]];
}

function shiftH(H: Homography, du: number, dv: number): Homography {
  // New lattice coords (u', v') = (u + du, v + dv): H' = H * T(-du, -dv).
  const t = [1, 0, -du, 0, 1, -dv, 0, 0, 1];
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += H[i * 3 + k]! * t[k * 3 + j]!;
  return r;
}

/** Assign the faces' lattice directions to cube axes and place each face on a camera side. */
function placeFaces(faces: FaceFit[], others: Blob[] = []): { placed: PlacedFace[]; misaligned: number } {
  if (faces.length === 0) return { placed: [], misaligned: 0 };
  // Faces whose lattice fits none of the cube's axes: a layer turned out of line.
  let misaligned = 0;
  // --- cluster lattice directions into cube axes
  const axes: V2[] = [];
  const assign: { iu: number; su: number; iv: number; sv: number; fit: FaceFit }[] = [];
  // Match cost of an image step against an axis: angle plus length mismatch (sign is free).
  const cost = (v: V2, i: number): number => {
    const a = axes[i]!;
    const r = len(v) / len(a);
    const c = Math.abs(crossN(v, a));
    if (c > 0.34 || r < 0.55 || r > 1.8) return Infinity;
    return c + 0.5 * Math.abs(Math.log(r));
  };
  const sign = (v: V2, i: number) => Math.sign(v[0] * axes[i]![0] + v[1] * axes[i]![1]) || 1;
  for (const fit of faces) {
    const [a, b] = steps(fit.H);
    if (axes.length === 0) {
      axes.push(a, b);
      assign.push({ iu: 0, su: 1, iv: 1, sv: 1, fit });
      continue;
    }
    const taken = new Set(assign.map((x) => [x.iu, x.iv].sort().join()));
    let bestCost = Infinity;
    let pick: { iu: number; iv: number; newAxis: 'u' | 'v' | null } | null = null;
    if (axes.length === 2) {
      // A second face shares exactly one axis with the first.
      for (let i = 0; i < 2; i++) {
        const cu = cost(a, i);
        if (cu < bestCost) [bestCost, pick] = [cu, { iu: i, iv: 2, newAxis: 'v' }];
        const cv = cost(b, i);
        if (cv < bestCost) [bestCost, pick] = [cv, { iu: 2, iv: i, newAxis: 'u' }];
      }
    } else {
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          if (i === j || taken.has([i, j].sort().join())) continue;
          const c = cost(a, i) + cost(b, j);
          if (c < bestCost) [bestCost, pick] = [c, { iu: i, iv: j, newAxis: null }];
        }
      }
    }
    if (!pick || !Number.isFinite(bestCost)) {
      if (fit.inliers.length >= 4) misaligned++;
      continue;
    }
    if (pick.newAxis === 'u') axes.push(a);
    if (pick.newAxis === 'v') axes.push(b);
    assign.push({ iu: pick.iu, su: sign(a, pick.iu), iv: pick.iv, sv: sign(b, pick.iv), fit });
  }
  if (axes.length === 2) {
    // Third axis from orthonormality of the projection rows (orthographic).
    const c = -(axes[0]![0] * axes[0]![1] + axes[1]![0] * axes[1]![1]);
    const d = axes[0]![1] ** 2 + axes[1]![1] ** 2 - axes[0]![0] ** 2 - axes[1]![0] ** 2;
    const m = Math.hypot(d, 2 * c);
    axes.push([Math.sqrt(Math.max(0, (m + d) / 2)), Math.sign(c || 1) * Math.sqrt(Math.max(0, (m - d) / 2))]);
  }
  const rowX = axes.map((a) => a[0]);
  const rowY = axes.map((a) => a[1]);
  const L = Math.sqrt((rowX.reduce((s, v) => s + v * v, 0) + rowY.reduce((s, v) => s + v * v, 0)) / 2);
  const r1 = rowX.map((v) => v / L);
  const r2 = rowY.map((v) => v / L);
  const r3 = [r1[1]! * r2[2]! - r1[2]! * r2[1]!, r1[2]! * r2[0]! - r1[0]! * r2[2]!, r1[0]! * r2[1]! - r1[1]! * r2[0]!];

  // --- choose depth sign and window shifts so the faces agree on the cube centre
  type Option = { du: number; dv: number };
  const shiftOptions = assign.map(({ fit }) => {
    const opts: Option[] = [];
    for (let du = -1; du <= 1; du++) {
      for (let dv = -1; dv <= 1; dv++) {
        if (fit.fixed && (du || dv)) continue;
        if (fit.inliers.every((p) => p.u + du >= 0 && p.u + du <= 2 && p.v + dv >= 0 && p.v + dv <= 2)) opts.push({ du, dv });
      }
    }
    return opts;
  });
  let best: { err: number; h: number; shifts: Option[] } | null = null;
  const combos = (i: number): Option[][] =>
    i === assign.length ? [[]] : shiftOptions[i]!.flatMap((o) => combos(i + 1).map((rest) => [o, ...rest]));
  const allCombos = combos(0);
  const inverses = assign.map((a) => invertH(a.fit.H));
  /** Cells of face i (with its shift) that fall inside face j (with its shift). */
  const overlap = (shifts: Option[]): number => {
    let n = 0;
    assign.forEach((a, i) => {
      for (let u = 0; u < 3; u++) {
        for (let v = 0; v < 3; v++) {
          const [x, y] = applyH(a.fit.H, u - shifts[i]!.du, v - shifts[i]!.dv);
          assign.forEach((_, j) => {
            if (j === i) return;
            const [uj, vj] = applyH(inverses[j]!, x, y);
            const su = uj + shifts[j]!.du;
            const sv = vj + shifts[j]!.dv;
            if (su > -0.4 && su < 2.4 && sv > -0.4 && sv < 2.4) n++;
          });
        }
      }
    });
    return n;
  };
  for (const h of [1, -1]) {
    for (const shifts of allCombos) {
      const centres = assign.map((a, i) => {
        const k = 3 - a.iu - a.iv;
        const sigma = Math.sign(h * r3[k]!) || 1;
        const [x, y] = applyH(a.fit.H, 1 - shifts[i]!.du, 1 - shifts[i]!.dv);
        return [x - 1.5 * L * sigma * r1[k]!, -y - 1.5 * L * sigma * r2[k]!];
      });
      const mx = centres.reduce((s, c) => s + c[0]!, 0) / centres.length;
      const my = centres.reduce((s, c) => s + c[1]!, 0) / centres.length;
      // Prefer no shift when the evidence is equal.
      const shiftCost = shifts.reduce((s, o) => s + Math.abs(o.du) + Math.abs(o.dv), 0) * 0.05 * L * L;
      const err = centres.reduce((s, c) => s + (c[0]! - mx) ** 2 + (c[1]! - my) ** 2, 0) + shiftCost + overlap(shifts) * 4 * L * L;
      if (!best || err < best.err) best = { err, h, shifts };
    }
  }
  let { h, shifts } = best!;
  if (assign.length === 1) {
    // One face: the depth sign is ambiguous (Necker). The rest of the cube lies
    // opposite the face normal, so use nearby unexplained sticker blobs; with
    // no evidence prefer the face tilting up (cameras usually look from above).
    const a = assign[0]!;
    const k = 3 - a.iu - a.iv;
    const [cx, cy] = applyH(a.fit.H, 1, 1);
    const used = new Set(a.fit.inliers.map((p) => p.blob));
    const near = others.filter((b) => !used.has(b) && Math.hypot(b.cx - cx, b.cy - cy) < 4 * L);
    const nxy = (hh: number) => {
      const sigma = Math.sign(hh * r3[k]!) || 1;
      return [sigma * r1[k]!, sigma * r2[k]!];
    };
    let vote = 0;
    for (const b of near) {
      const n = nxy(1);
      vote += -((b.cx - cx) * n[0]! + -(b.cy - cy) * n[1]!); // blobs behind the +1 normal favour h = +1
    }
    if (near.length >= 2) h = vote >= 0 ? 1 : -1;
    else h = nxy(1)[1]! >= nxy(-1)[1]! ? 1 : -1;
  }
  const R = [...r1, ...r2, ...r3.map((v) => v * h)];
  const Q = snapRotation(R);

  const placed: PlacedFace[] = assign.map((a, i) => {
    const H = shiftH(a.fit.H, shifts[i]!.du, shifts[i]!.dv);
    const fit: FaceFit = { H, inliers: a.fit.inliers.map((p) => ({ ...p, u: p.u + shifts[i]!.du, v: p.v + shifts[i]!.dv })) };
    const k = 3 - a.iu - a.iv;
    const sigma = Math.sign(h * r3[k]!) || 1;
    const normal = [0, 0, 0];
    normal[k] = sigma;
    const side = sideOf(mul3(Q, normal));
    const cells: V2[] = new Array(9);
    for (let u = 0; u < 3; u++) {
      for (let v = 0; v < 3; v++) {
        const p = [0, 0, 0];
        p[a.iu] = a.su * (u - 1);
        p[a.iv] = a.sv * (v - 1);
        p[k] = sigma;
        cells[cellOf(side, mul3(Q, p))] = [u, v];
      }
    }
    return { fit, src: a.fit, shift: [shifts[i]!.du, shifts[i]!.dv], side, cells, score: fit.inliers.length, facing: Math.abs(r3[k]!) };
  });
  // One face per side.
  const bySide = new Map<ViewSide, PlacedFace>();
  for (const p of placed) {
    const prev = bySide.get(p.side);
    if (!prev || p.score > prev.score) bySide.set(p.side, p);
  }
  return { placed: [...bySide.values()], misaligned };
}

/**
 * Largest consistent offset (lattice units) of one row or column of a face
 * relative to a lattice fitted to the rest: a layer slightly turned.
 */
export function lineShift(fit: FaceFit): number {
  if (fit.inliers.length < 6) return 0;
  let worst = 0;
  for (const axis of ['u', 'v'] as const) {
    for (let k = 0; k < 3; k++) {
      const line = fit.inliers.filter((p) => p[axis] === k);
      const rest = fit.inliers.filter((p) => p[axis] !== k);
      if (line.length < 2 || rest.length < 4) continue;
      // Affine is stable when extrapolating from two lines; perspective within one face is small.
      const H = fitHomography(rest.slice(0, 3).length === 3 ? rest.map((p) => ({ u: p.u, v: p.v, x: p.blob.cx, y: p.blob.cy })) : [], true);
      if (!H) continue;
      const Hi = invertH(H);
      const res = line.map((p) => {
        const [u, v] = applyH(Hi, p.blob.cx, p.blob.cy);
        return [u - p.u, v - p.v];
      });
      // A turning layer slides along its own line: u-lines (fixed u) move in v, v-lines in u.
      const along = res.map((r) => (axis === 'u' ? r[1]! : r[0]!));
      const mean = along.reduce((s, a) => s + a, 0) / along.length;
      const consistent = along.every((a) => Math.sign(a) === Math.sign(mean));
      if (consistent) worst = Math.max(worst, Math.abs(mean));
    }
  }
  return worst;
}

/** Median Lab of the pixels within `radius` of (x, y), plus a spread measure. */
function sample(frame: RawFrame, x: number, y: number, radius: number): { lab: Lab; spread: number } | null {
  const r = Math.max(1, Math.round(radius));
  const labs: Lab[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const px = Math.round(x + dx);
      const py = Math.round(y + dy);
      if (px < 0 || py < 0 || px >= frame.width || py >= frame.height) continue;
      const i = (py * frame.width + px) * 4;
      labs.push(rgbToLab(frame.data[i]!, frame.data[i + 1]!, frame.data[i + 2]!));
    }
  }
  if (labs.length < 3) return null;
  const med = (k: number) => {
    const v = labs.map((l) => l[k]!).sort((a, b) => a - b);
    return v[v.length >> 1]!;
  };
  const lab: Lab = [med(0), med(1), med(2)];
  const dists = labs.map((l) => labDistance(l, lab)).sort((a, b) => a - b);
  return { lab, spread: dists[Math.floor(dists.length * 0.75)]! };
}

export function observeDetailed(
  frame: RawFrame,
  tMs: number,
  frameIndex: number,
  calibration: Calibration,
  opts: ObserveOptions = {},
): { obs: FrameObservation; debug: ObserveDebug } {
  const img = labImage(frame, SCALE, opts.fullResGaps ?? true);
  const { blobs } = findBlobs(img);
  const candidates = stickerCandidates(blobs, calibration, img.width * img.height, opts.gate, opts.minGapBorder);
  // Real stickers are separated by plastic; a patterned background's patches touch.
  const hasGaps = (fit: FaceFit) => {
    const at = new Map(fit.inliers.map((p) => [p.u * 3 + p.v, p.blob]));
    let pairs = 0;
    let gaps = 0;
    for (const p of fit.inliers) {
      const right = p.u < 2 ? at.get((p.u + 1) * 3 + p.v) : undefined;
      const below = p.v < 2 ? at.get(p.u * 3 + p.v + 1) : undefined;
      for (const q of [right, below]) {
        if (!q) continue;
        pairs++;
        if (crossesGap(img, p.blob, q)) gaps++;
      }
    }
    if (pairs === 0 || gaps >= 0.75 * pairs) return true;
    // Stickerless cubes under blur lose their seams; a scrambled face still shows several sticker colours.
    const colours = new Set(fit.inliers.map((p) => classify(p.blob.lab, calibration, 40).color));
    // In stickerless mode (relaxed border rule) tiles touch without any dark seam.
    const minGaps = (opts.minGapBorder ?? 0.5) < 0.5 ? 0 : 0.25;
    return gaps >= minGaps * pairs && colours.size >= 3;
  };
  const lattice = findFaces(candidates, { accept: hasGaps });
  const scaled = (q: V2[], k: number): V2[] => {
    const cx = q.reduce((a, p) => a + p[0], 0) / 4, cy = q.reduce((a, p) => a + p[1], 0) / 4;
    return q.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k] as V2);
  };
  const detections = opts.detector ? detectFaces(opts.detector, frame, opts.detectMin ?? 0.3).slice(0, 6) : [];
  const proposals = [...(opts.track ?? []), ...detections.flatMap((d) => (opts.detectScales ?? [1]).map((k) => scaled(d.quad, k)))];
  const refined = opts.refiner ? refineFits(frame, lattice, opts.refiner, opts.refinerMinFace ?? 0.5, opts.refinerGrow ?? true, proposals, opts.trackMinFace) : null;
  const faces = refined ? refined.fits : lattice;
  if (!faces.length && opts.landmarks && opts.stickerPoints) {
    const fit = fitLandmarkFace(opts.landmarks, opts.stickerPoints, SCALE);
    if (fit) faces.push(fit);
  }
  const debug: ObserveDebug = { blobs, candidates, faces, samples: [], points: [], quads: refined?.quads ?? [] };
  const placedAll = placeFaces(faces, candidates);
  const misaligned = placedAll.misaligned;
  const placed = placedAll.placed.filter((p) => p.facing >= (opts.minFacing ?? 0));
  if (placed.length === 0) return { obs: { frame: frameIndex, tMs, cubeFound: false, sides: [] }, debug };

  const fittedQuads: StickerQuad[] = [];
  const sides: SideReading[] = placed.map((p) => {
    const labs: (Lab | null)[] = [];
    const pts: [number, number][] = [];
    debug.samples.push(labs);
    debug.points.push(pts);
    const stickers: StickerReading[] = p.cells.map(([u, v]) => {
      if (opts.stickerPoints) {
        const corner = (dx: number, dy: number): V2 => {
          const [x, y] = applyH(p.fit.H, u + dx, v + dy);
          return [x * SCALE, y * SCALE];
        };
        fittedQuads.push([corner(-.5, -.5), corner(.5, -.5), corner(.5, .5), corner(-.5, .5)]);
      }
      const [x, y] = applyH(p.fit.H, u, v);
      const [ju, jv] = jacobian(p.fit.H, u, v);
      const pitch = Math.min(len(ju as V2), len(jv as V2)) * SCALE;
      const s = sample(frame, x * SCALE, y * SCALE, pitch * 0.2);
      labs.push(s?.lab ?? null);
      pts.push([x * SCALE, y * SCALE]);
      const cu = Math.round(u - p.shift[0]), cv = Math.round(v - p.shift[1]);
      const probs = cu >= 0 && cu < 3 && cv >= 0 && cv < 3 ? refined?.colours.get(p.src)?.[cv * 3 + cu] : undefined;
      if (probs) {
        let best = 0;
        for (let k = 1; k < 6; k++) if (probs[k]! > probs[best]!) best = k;
        const facing = Math.min(1, p.facing / 0.35);
        return { color: REFINER_COLOURS[best]!, confidence: probs[best]! * facing, probs: Object.fromEntries(REFINER_COLOURS.map((c, k) => [c, probs[k]!])) };
      }
      if (!s) return { color: null, confidence: 0 };
      const c = classify(s.lab, calibration);
      if (c.color === null) return { color: null, confidence: 0 };
      const uniform = s.spread < 10 ? 1 : Math.max(0, 1 - (s.spread - 10) / 15);
      // Steeply foreshortened faces are read less reliably.
      const facing = Math.min(1, p.facing / 0.35);
      return { color: c.color, confidence: c.confidence * uniform * facing, probs: c.probs };
    });
    return { side: p.side, stickers };
  });

  if (opts.stickerPoints) {
    const assigned = assignStickerPoints(fittedQuads, opts.stickerPoints);
    let offset = 0;
    for (const side of sides) {
      side.stickers = assigned.slice(offset, offset + side.stickers.length);
      offset += side.stickers.length;
    }
  }

  // Bounding box of all fitted faces.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of placed) {
    for (const [u, v] of [[-0.5, -0.5], [-0.5, 2.5], [2.5, -0.5], [2.5, 2.5]] as V2[]) {
      const [x, y] = applyH(p.fit.H, u, v);
      x0 = Math.min(x0, x * SCALE);
      y0 = Math.min(y0, y * SCALE);
      x1 = Math.max(x1, x * SCALE);
      y1 = Math.max(y1, y * SCALE);
    }
  }
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(frame.width, x1);
  y1 = Math.min(frame.height, y1);

  // Mid-turn: full-size sticker blobs inside a face's area but off its lattice points (a layer turned away).
  const used = new Set(placed.flatMap((p) => p.fit.inliers.map((i) => i.blob)));
  const areas = [...used].map((b) => b.area).sort((a, b) => a - b);
  const medianArea = areas[areas.length >> 1] ?? 0;
  const inverses = placed.map((p) => invertH(p.fit.H));
  const stray = candidates.filter((b) => {
    if (used.has(b) || b.area < 0.3 * medianArea) return false;
    return inverses.some((Hi) => {
      const [u, v] = applyH(Hi, b.cx, b.cy);
      const inside = u > -0.4 && u < 2.4 && v > -0.4 && v < 2.4;
      return inside && Math.hypot(u - Math.round(u), v - Math.round(v)) > 0.3;
    });
  }).length;

  const cues = opts.midTurnCues ?? {};
  return {
    obs: {
      frame: frameIndex,
      tMs,
      cubeFound: true,
      bbox: [x0, y0, x1 - x0, y1 - y0],
      sides,
      midTurn:
        ((cues.stray ?? false) && stray >= 2) ||
        ((cues.misaligned ?? false) && misaligned > 0) ||
        ((cues.shift ?? true) && placed.some((p) => lineShift(p.fit) > (opts.lineShift ?? 0.18))),
    },
    debug,
  };
}

/**
 * k-means of sticker colours into six clusters seeded with the typical colours,
 * then the label assignment (of all 720) closest to the typical colours overall.
 * `weights` lets large patches count more.
 */
export function clusterCentroids(points: Lab[], base: Calibration = defaultCalibration(), weights?: number[]): Calibration {
  if (points.length < 6) return base;
  // k-means seeded with the typical colours.
  let centres = COLORS.map((c) => base.centroids[c] as Lab);
  for (let iter = 0; iter < 10; iter++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    points.forEach((p, pi) => {
      const wgt = weights?.[pi] ?? 1;
      let best = 0;
      for (let k = 1; k < 6; k++) if (labDistance(p, centres[k]!) < labDistance(p, centres[best]!)) best = k;
      const s = sums[best]!;
      s[0]! += p[0] * wgt;
      s[1]! += p[1] * wgt;
      s[2]! += p[2] * wgt;
      s[3]! += wgt;
    });
    centres = centres.map((c, k) => {
      const s = sums[k]!;
      return s[3]! > 0 ? ([s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!] as Lab) : c;
    });
  }
  // Best label assignment over all 720 permutations.
  let bestPerm: number[] = [0, 1, 2, 3, 4, 5];
  let bestCost = Infinity;
  const permute = (prefix: number[], rest: number[]) => {
    if (rest.length === 0) {
      const cost = prefix.reduce((s, k, label) => s + labDistance(centres[k]!, base.centroids[COLORS[label]!] as Lab), 0);
      if (cost < bestCost) {
        bestCost = cost;
        bestPerm = prefix;
      }
      return;
    }
    rest.forEach((r, i) => permute([...prefix, r], [...rest.slice(0, i), ...rest.slice(i + 1)]));
  };
  permute([], [0, 1, 2, 3, 4, 5]);
  const centroids = Object.fromEntries(COLORS.map((c, label) => [c, centres[bestPerm[label]!]!])) as Calibration['centroids'];
  return { centroids, space: 'lab' };
}


/**
 * Colour centroids from frames of a solved cube that between them show every
 * face. Each detected face contributes its median colour; the face colours are
 * clustered into six and matched to labels by the closest overall assignment
 * to typical sticker colours.
 */
export function calibrate(frames: RawFrame[]): Calibration {
  const base = defaultCalibration();
  const points: Lab[] = [];
  frames.forEach((frame, i) => {
    const { debug } = observeDetailed(frame, 0, i, base, { gate: 45 });
    for (const labs of debug.samples) {
      const ok = labs.filter((l): l is Lab => l !== null);
      if (ok.length < 4) continue;
      const med = (k: number) => ok.map((l) => l[k]!).sort((a, b) => a - b)[ok.length >> 1]!;
      points.push([med(0), med(1), med(2)]);
    }
  });
  return clusterCentroids(points, base);
}

/**
 * Colour centroids from ordinary footage (no solved cube needed): sticker-shaped
 * patches from many frames are clustered into six colours. Assumes the frames
 * show a scrambled cube, so all six colours appear in similar amounts.
 */
export function calibrateFromFootage(frames: RawFrame[], opts: { minGapBorder?: number } = {}): Calibration {
  const base = defaultCalibration();
  const points: Lab[] = [];
  const weights: number[] = [];
  for (const frame of frames) {
    const img = labImage(frame, SCALE);
    const { blobs } = findBlobs(img);
    for (const b of blobs) {
      if (b.area < 20 || b.area > (img.width * img.height) / 25) continue;
      if (shapeRatio(b) > 1.2 || elongation(b) > 4 || b.gapBorder < (opts.minGapBorder ?? 0.15)) continue;
      // Skin, plastic and grey background are not sticker colours.
      const chroma = Math.hypot(b.lab[1], b.lab[2]);
      const nearSkin = SKIN_LAB.some((k) => labDistance(b.lab, k) < 12);
      if (nearSkin || (chroma < 12 && b.lab[0] < 70) || b.lab[0] < 15) continue;
      points.push(b.lab);
      weights.push(Math.sqrt(b.area));
    }
  }
  return points.length >= 12 ? clusterCentroids(points, base, weights) : base;
}

export function observe(frame: RawFrame, tMs: number, frameIndex: number, calibration: Calibration): FrameObservation {
  return observeDetailed(frame, tMs, frameIndex, calibration).obs;
}
