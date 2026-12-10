import type { Face, TimedMove } from '@cube/contracts';
import { applyMove } from '@cube/engine';
import { FACE_NORMAL, FACE_ORDER, faceletIndex, type Vec } from './geometry.js';
import { stateAt } from './state.js';

/** Camera orbit in degrees (see scene.applyView). */
export interface View {
  yaw: number;
  pitch: number;
}

export const DEFAULT_VIEW: View = { yaw: -34, pitch: -26 };
/** Looking up at the bottom face, so a cross on D can be seen. */
export const CROSS_VIEW: View = { yaw: -34, pitch: 32 };
/** Front face toward the viewer, top layer on top: OLL, PLL, AUF. */
export const LAST_LAYER_VIEW: View = { yaw: -12, pitch: -52 };

export type Slot = 'FR' | 'FL' | 'BR' | 'BL';
export const SLOT_ORDER: readonly Slot[] = ['FR', 'FL', 'BR', 'BL'];
const SLOT_YAW: Record<Slot, number> = { FR: -40, FL: 40, BR: -140, BL: 140 };
const PAIR_PITCH = -22;

export const pairView = (slot: Slot): View => ({ yaw: SLOT_YAW[slot], pitch: PAIR_PITCH });

/** Smallest yaw equivalent to `to` (mod 360) that is within 180 degrees of `from`. */
export function shortestYaw(from: number, to: number): number {
  return from + ((((to - from) % 360) + 540) % 360) - 180;
}

/** Ease-out cubic, 0..1 -> 0..1. */
export const easeOutCubic = (k: number): number => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;

/** Camera at progress `k` of a tween, taking the short way round in yaw. */
export function tweenView(from: View, to: View, k: number): View {
  const e = easeOutCubic(k);
  const yaw = shortestYaw(from.yaw, to.yaw);
  return { yaw: from.yaw + (yaw - from.yaw) * e, pitch: from.pitch + (to.pitch - from.pitch) * e };
}

const SLOT_POS: Record<Slot, { corner: Vec; edge: Vec }> = {
  FR: { corner: [1, -1, 1], edge: [1, 0, 1] },
  FL: { corner: [-1, -1, 1], edge: [-1, 0, 1] },
  BR: { corner: [1, -1, -1], edge: [1, 0, -1] },
  BL: { corner: [-1, -1, -1], edge: [-1, 0, -1] },
};
const CROSS_EDGES: Vec[] = [[1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1]];

const centre = (f: string, face: Face) => f[FACE_ORDER.indexOf(face) * 9 + 4]!;
const faceNormals = (pos: Vec): Face[] =>
  FACE_ORDER.filter((face) => {
    const n = FACE_NORMAL[face];
    return n[0] * pos[0] + n[1] * pos[1] + n[2] * pos[2] === 1;
  });
const cubieOk = (f: string, pos: Vec) =>
  faceNormals(pos).every((face) => f[faceletIndex(pos, face)] === centre(f, face));

/** Is the D-layer slot (corner + edge) solved in this facelet string, in the render frame? */
export function slotSolved(facelets: string, slot: Slot): boolean {
  const { corner, edge } = SLOT_POS[slot];
  return cubieOk(facelets, corner) && cubieOk(facelets, edge);
}

/** Is the cross on the render frame's D face solved? */
export function crossOnDown(facelets: string): boolean {
  return CROSS_EDGES.every((p) => cubieOk(facelets, p));
}

/** Slots solved in a state, in SLOT_ORDER. */
export function solvedSlots(facelets: string): Slot[] {
  return SLOT_ORDER.filter((s) => slotSolved(facelets, s));
}

/** Slots solved at `after` but not at `before`, in SLOT_ORDER. */
export function newlySolvedSlots(before: string, after: string): Slot[] {
  return SLOT_ORDER.filter((s) => slotSolved(after, s) && !slotSolved(before, s));
}

export interface FocusSegment {
  startMs: number;
  endMs: number;
  view: View;
}

export interface FocusStep {
  step: string;
  startMs: number;
  endMs: number;
  moveCount?: number;
  pairNumbers?: number[];
}

const isCross = (id: string) => /^x{0,3}cross$/.test(id);
const isPair = (id: string) => /^f2l-\d$/.test(id);
const isLastLayer = (id: string) => /^(oll|eoll|ocll|coll|cmll|zbll|zbls|ll|pll|epll|cpll|auf)$/.test(id);

/**
 * Camera target for each step, computed from the cube state in the render
 * frame (coach slot names may be relative to the centres, not to the view).
 * `moves` should be the same list the cube is drawn with. Pure and
 * deterministic; memoise per solve.
 */
export function focusViews(scramble: string, moves: readonly TimedMove[], steps: readonly FocusStep[]): FocusSegment[] {
  const out: FocusSegment[] = [];
  let prev: View = DEFAULT_VIEW;
  for (const s of steps) {
    let view: View | null = null;
    try {
      const at = (t: number) => stateAt(scramble, moves, t).facelets;
      if (isCross(s.step)) {
        view = crossOnDown(at(s.endMs)) ? CROSS_VIEW : DEFAULT_VIEW;
      } else if (isPair(s.step)) {
        // Whole-cube rotations inside the step move the slots in the render frame: carry the
        // starting state through them so before and after are compared in the same frame.
        let before = at(s.startMs);
        for (const m of moves) {
          if (m.endMs > s.startMs && m.endMs <= s.endMs && 'xyz'.includes(m.move.family)) before = applyMove(before, m.move);
        }
        const slots = newlySolvedSlots(before, at(s.endMs));
        const multi = (s.pairNumbers?.length ?? 1) > 1;
        if (slots.length === 1 || (slots.length > 1 && multi)) view = pairView(slots[0]!);
        else view = prev; // none or ambiguous: keep the previous target
      } else if (isLastLayer(s.step)) {
        view = LAST_LAYER_VIEW;
      } else {
        view = DEFAULT_VIEW;
      }
    } catch {
      view = prev;
    }
    out.push({ startMs: s.startMs, endMs: s.endMs, view });
    prev = view;
  }
  return out;
}

/** The camera target at `timeMs`: the step containing it (or the latest one begun), else the default view. */
export function focusAt(segments: readonly FocusSegment[], timeMs: number): View {
  let hit: FocusSegment | null = null;
  for (const s of segments) if (timeMs >= s.startMs) hit = s;
  return hit ? hit.view : DEFAULT_VIEW;
}
