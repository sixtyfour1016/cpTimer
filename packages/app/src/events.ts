/** The 17 WCA events, with the cubing.js puzzle used to draw their scrambles. */
import type { EventId } from '@cube/timer';

export interface EventDef {
  id: EventId;
  name: string;
  short: string;
  /** cubing.js puzzle id for the preview. */
  puzzle: string;
}

export const EVENTS: readonly EventDef[] = [
  { id: '333', name: '3x3x3', short: '3x3', puzzle: '3x3x3' },
  { id: '222', name: '2x2x2', short: '2x2', puzzle: '2x2x2' },
  { id: '444', name: '4x4x4', short: '4x4', puzzle: '4x4x4' },
  { id: '555', name: '5x5x5', short: '5x5', puzzle: '5x5x5' },
  { id: '666', name: '6x6x6', short: '6x6', puzzle: '6x6x6' },
  { id: '777', name: '7x7x7', short: '7x7', puzzle: '7x7x7' },
  { id: '333oh', name: '3x3x3 One-Handed', short: 'OH', puzzle: '3x3x3' },
  { id: 'clock', name: 'Clock', short: 'Clock', puzzle: 'clock' },
  { id: 'minx', name: 'Megaminx', short: 'Mega', puzzle: 'megaminx' },
  { id: 'pyram', name: 'Pyraminx', short: 'Pyra', puzzle: 'pyraminx' },
  { id: 'skewb', name: 'Skewb', short: 'Skewb', puzzle: 'skewb' },
  { id: 'sq1', name: 'Square-1', short: 'SQ1', puzzle: 'square1' },
  { id: '333bf', name: '3x3x3 Blindfolded', short: '3BLD', puzzle: '3x3x3' },
  { id: '444bf', name: '4x4x4 Blindfolded', short: '4BLD', puzzle: '4x4x4' },
  { id: '555bf', name: '5x5x5 Blindfolded', short: '5BLD', puzzle: '5x5x5' },
  { id: '333mbf', name: '3x3x3 Multi-Blind', short: 'MBLD', puzzle: '3x3x3' },
  { id: '333fm', name: '3x3x3 Fewest Moves', short: 'FMC', puzzle: '3x3x3' },
];

export const eventDef = (id: EventId): EventDef =>
  EVENTS.find((e) => e.id === id) ?? { id, name: id, short: id, puzzle: '3x3x3' };

export const isBlind = (id: EventId): boolean => id.endsWith('bf');

/** Big puzzles have long scrambles; the scramble text gets smaller for them. */
export const isLongScramble = (id: EventId): boolean => ['555', '666', '777', 'minx', '555bf'].includes(id);

/** Events a virtual or smart 3x3 can time: every 3x3 event except FMC and multi-blind. */
export const supportsCubeInput = (id: EventId): boolean =>
  eventDef(id).puzzle === '3x3x3' && id !== '333fm' && id !== '333mbf';
