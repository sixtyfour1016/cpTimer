/**
 * The scramble menu: which kinds of scramble each event can draw, and the
 * generator for each. 'wca' (the official random-state scramble) is always
 * the first and the fallback. The other types are practice scrambles for the
 * 3x3 family; each reaches a state with the property its description names.
 */
import { applyMoves, multiply, parseAlg, solvedState, type CubieState } from '@cube/engine';
import type { Move } from '@cube/contracts';
import type { EventId } from '@cube/timer';
import { TARGETS, randInt, type Rng } from './states.js';

export interface ScrambleType {
  id: string;
  label: string;
  group: string;
  description: string;
}

export const DEFAULT_SCRAMBLE_TYPE = 'wca';

const WCA: ScrambleType = {
  id: 'wca',
  label: 'WCA',
  group: 'Random',
  description: 'The official random-state scramble, as used in competitions.',
};

const THREE: readonly ScrambleType[] = [
  WCA,
  { id: 'moves', label: 'Random moves', group: 'Random', description: '25 random face turns. Not uniformly random, but what a hand scramble looks like.' },
  { id: 'ru', label: '2-gen (R, U)', group: 'Random', description: '25 random turns of R and U only.' },
  { id: 'ruf', label: '3-gen (R, U, F)', group: 'Random', description: '25 random turns of R, U and F only.' },
  { id: 'edges', label: 'Edges only', group: 'Random', description: 'Corners solved, edges random.' },
  { id: 'corners', label: 'Corners only', group: 'Random', description: 'Edges solved, corners random.' },
  { id: 'cross', label: 'Cross solved', group: 'First layer', description: 'The four D-layer edges are solved; everything else is random.' },
  { id: 'easycross', label: 'Easy cross', group: 'First layer', description: 'The cross can be solved in at most 3 moves.' },
  { id: 'xcross', label: 'XCross solved', group: 'First layer', description: 'The cross and one random F2L pair (corner and edge) are solved; everything else is random.' },
  { id: 'easyxcross', label: 'Easy XCross', group: 'First layer', description: 'An XCross (cross plus one F2L pair) can be solved in at most 4 moves.' },
  { id: 'eoline', label: 'EOLine solved', group: 'First layer', description: 'All edges are oriented and the DF and DB edges are in place; corners are random.' },
  { id: 'f2l', label: 'F2L', group: 'Last layer', description: 'The last layer is solved; the first two layers are random.' },
  { id: 'lsll', label: 'LSLL', group: 'Last layer', description: 'The cross and three F2L pairs are solved; the last slot and the last layer are random.' },
  { id: 'll', label: 'Last layer', group: 'Last layer', description: 'The first two layers are solved; the last layer is random.' },
  { id: 'coll', label: 'COLL', group: 'Last layer', description: 'F2L solved and the last-layer edges oriented; the corners are in any permutation and orientation.' },
  { id: 'oll', label: 'OLL', group: 'Last layer', description: 'F2L solved and every last-layer piece in its place but twisted or flipped: solving the OLL solves the cube.' },
  { id: 'pll', label: 'PLL', group: 'Last layer', description: 'F2L solved and the last layer oriented; its pieces are permuted (a random PLL case with a random U-turn offset).' },
];

const THREE_EVENTS = new Set(['333', '333oh', '333bf']);

/** The scramble types an event offers; the first is always the default. */
export function scrambleTypesFor(event: EventId): ScrambleType[] {
  return THREE_EVENTS.has(event) ? [...THREE] : [WCA];
}

const find = (event: EventId, id: string): ScrambleType | undefined => scrambleTypesFor(event).find((t) => t.id === id);

/** The label for a type id, falling back to the default type's. */
export const scrambleTypeLabel = (event: EventId, id: string): string => (find(event, id) ?? WCA).label;

/** The id to actually use: `id` if the event offers it, else 'wca'. */
export const resolveScrambleType = (event: EventId, id: string | undefined): string =>
  id !== undefined && find(event, id) ? id : DEFAULT_SCRAMBLE_TYPE;

const FACES = ['U', 'D', 'L', 'R', 'F', 'B'] as const;
const SUFFIX = ['', "'", '2'] as const;

const OPPOSITE: Record<string, string> = { U: 'D', D: 'U', L: 'R', R: 'L', F: 'B', B: 'F' };

/** Random turns of `faces`, never the same face twice in a row, nor X Y X across opposite faces. */
export function randomTurns(rng: Rng, faces: readonly string[], length: number): string {
  const out: string[] = [];
  let last = '';
  let beforeLast = '';
  while (out.length < length) {
    const face = faces[randInt(rng, faces.length)]!;
    if (face === last || (face === beforeLast && OPPOSITE[face] === last)) continue;
    out.push(face + SUFFIX[randInt(rng, 3)]!);
    beforeLast = last;
    last = face;
  }
  return out.join(' ');
}

/** `state` followed by 1 to `maxDepth` random turns: a state that many moves from `state`. */
function nudged(rng: Rng, state: CubieState, maxDepth: number): CubieState {
  const depth = 1 + randInt(rng, maxDepth);
  const moves: Move[] = parseAlg(randomTurns(rng, FACES, depth));
  return multiply(state, applyMoves(solvedState(), moves));
}

/** Types whose scramble is a plain random move sequence, no solver needed. */
const MOVE_TYPES: Record<string, readonly string[]> = {
  moves: FACES,
  ru: ['R', 'U'],
  ruf: ['R', 'U', 'F'],
};

/** The state a constructed type's scramble must reach. */
export function targetFor(typeId: string, rng: Rng = Math.random): CubieState | null {
  if (typeId === 'easycross') return nudged(rng, TARGETS.cross!(rng), 3);
  if (typeId === 'easyxcross') return nudged(rng, TARGETS.xcross!(rng), 4);
  return TARGETS[typeId]?.(rng) ?? null;
}

/**
 * Generates one scramble. An unknown type, or one the event does not offer,
 * gives the official random-state scramble. Solving runs in cubing.js's
 * search worker; building the target state is a few microseconds.
 */
export async function generateScramble(event: EventId, typeId: string, rng: Rng = Math.random): Promise<string> {
  const id = resolveScrambleType(event, typeId);
  const moves = MOVE_TYPES[id];
  if (moves) return randomTurns(rng, moves, 25);
  const target = id === DEFAULT_SCRAMBLE_TYPE ? null : targetFor(id, rng);
  if (!target) {
    const { randomScrambleForEvent } = await import('cubing/scramble');
    return (await randomScrambleForEvent(event)).toString();
  }
  const { scrambleFor } = await import('./solve.js');
  return scrambleFor(target);
}
