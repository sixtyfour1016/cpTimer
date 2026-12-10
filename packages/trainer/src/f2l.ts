/**
 * F2L case recognition for one pair. A case is where the pair's corner and
 * edge are, and how they are twisted, relative to the slot they go into,
 * normalised for U turns. With the slot at front-right there are 41 cases
 * (and solved): 24 with both pieces in the U layer, 6 with only the edge in
 * the slot, 6 with only the corner in the slot and 5 with both in the slot.
 *
 * States are recoloured with the cross on D and the slot at FR (see
 * `pairView`), the same convention as the engine's OLL/PLL tables.
 */
import type { Face } from '@cube/contracts';
import { CO, CP, EO, EP, moveState, multiply, reframe, type CubieState } from '@cube/engine';

/** DFR corner and FR edge: the front-right slot's pieces. */
const SLOT_CORNER = 4;
const SLOT_EDGE = 8;
const U = moveState({ family: 'U', amount: 1 });

/**
 * One algorithm per F2L case (front-right slot, cross on D), no rotations.
 * Each was checked by the tests to solve its case and leave the cross and the
 * other slots alone; the two "both in slot, twisted and flipped" cases were
 * found by search. The library groups and orders them by case key.
 */
export const F2L_ALGS: readonly string[] = [
  "R U2 R' U' R U R'",
  "F U R U' R' F' R U' R'",
  "R' U' F' U F R F' U F",
  "F' U2 F U F' U' F",
  "U2 R U R' U R U' R'",
  "U' F' U2 F U' F' U F",
  "U R U2 R' U R U' R'",
  "U2 F' U' F U' F' U F",
  "U' R U' R' U R U R'",
  "R U' R' U2 F' U' F",
  "U F' U2 F U' R U R'",
  "U' F' U F",
  "U' R U R' U R U R'",
  "U F' U' F U2 F' U F",
  "R U R'",
  "U F' U2 F U2 F' U F",
  "U R U' R'",
  "U' R U2 R' U F' U' F",
  "F' U F U2 R U R'",
  "U F' U F U' F' U' F",
  "U' R U2 R' U2 R U' R'",
  "F' U' F",
  "U' R U R' U2 R U' R'",
  "U' R U' R' U F' U' F",
  "R U R' U' R U R' U' R U R'",
  "R U' R' F' U2 F",
  "U R U R' U2 R U R'",
  "U F' U' F U' R U R'",
  "U' R U' R' U2 R U' R'",
  "U' R U R' U F' U' F",
  "U' R' F R F' R U R'",
  "U R U' R' U' F' U F",
  "R U' R' U R U' R'",
  "F' U' F U F' U' F",
  "R U R' U' R U R'",
  "F' U F U' F' U F",
  "R2 U2 F R2 F' U2 R' U R'",
  "F' U2 F' U' F U' F' U2 F2",
  "R F U R U' R' F' U' R'",
  "R U2 R U R' U R U2 R2",
  "R U F R U R' U' F' R'",
];

export type F2lGroup = 'Corner up' | 'Corner on side' | 'Edge in slot' | 'Corner in slot' | 'Both in slot';

/** The pair's case key in a slot-at-FR view; '' when solved. Pieces outside U and FR give a key no case has. */
export function f2lKey(view: CubieState): string {
  let best = '';
  let s = view;
  for (let a = 0; a < 4; a++) {
    const p = s.subarray(CP, CP + 8).indexOf(SLOT_CORNER);
    const q = s.subarray(EP, EP + 12).indexOf(SLOT_EDGE);
    const k = `${p}${s[CO + p]}-${q}${s[EO + q]}`;
    if (a === 0 || k < best) best = k;
    s = multiply(s, U);
  }
  return best === '40-80' ? '' : best;
}

/** Which group a key belongs to. */
export function f2lGroup(key: string): F2lGroup {
  const cornerInSlot = key[0] === '4';
  const edgeInSlot = key[3] === '8';
  if (cornerInSlot && edgeInSlot) return 'Both in slot';
  if (cornerInSlot) return 'Corner in slot';
  if (edgeInSlot) return 'Edge in slot';
  return key[1] === '0' ? 'Corner up' : 'Corner on side';
}

const PERPENDICULAR: Record<Face, Face[]> = {
  U: ['F', 'R', 'B', 'L'],
  D: ['F', 'R', 'B', 'L'],
  F: ['U', 'R', 'D', 'L'],
  B: ['U', 'L', 'D', 'R'],
  R: ['U', 'B', 'D', 'F'],
  L: ['U', 'F', 'D', 'B'],
};

/**
 * Views of a state with the cross colour `cross` on D, one per side colour
 * at F: the slot at FR in each view is a different pair. Colour-anchored, so
 * the same pair gets the same view whatever whole-cube rotations happened.
 */
export function pairViews(state: CubieState, cross: Face): { front: Face; view: CubieState }[] {
  return PERPENDICULAR[cross].map((front) => ({ front, view: reframe(state, { D: cross, F: front })! }));
}

/** The FR slot of a view is solved. */
export const slotSolved = (view: CubieState): boolean =>
  view[CP + SLOT_CORNER] === SLOT_CORNER &&
  view[CO + SLOT_CORNER] === 0 &&
  view[EP + SLOT_EDGE] === SLOT_EDGE &&
  view[EO + SLOT_EDGE] === 0;
