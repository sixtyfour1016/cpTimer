/**
 * Solves and sessions as plain data, with immutable update helpers.
 *
 * Ids and timestamps are passed in by the caller, so nothing here reads a
 * clock or a random source. Storage (IndexedDB, sync) lives elsewhere and
 * persists these objects as they are.
 */
import type { TimedMove } from '@cube/contracts';
import type { Result } from './result.js';

/** WCA event ids, plus any custom id a user creates. */
export type EventId =
  | '333'
  | '222'
  | '444'
  | '555'
  | '666'
  | '777'
  | '333bf'
  | '333fm'
  | '333oh'
  | 'clock'
  | 'minx'
  | 'pyram'
  | 'skewb'
  | 'sq1'
  | '444bf'
  | '555bf'
  | '333mbf'
  | (string & {});

export interface Solve extends Result {
  id: string;
  scramble: string;
  /** The scramble type it was drawn from (an id from the app's scramble menu); absent = the official random-state scramble. */
  scrambleType?: string;
  /** When the solve finished, epoch milliseconds. */
  finishedAt: number;
  /** Inspection used, if inspection was on. */
  inspectionMs?: number;
  comment?: string;
  /** The cube used, an id into the user's cube list. */
  cubeId?: string;
  /** The cube's version, settings and lubes when this solve was done. */
  cubeSetup?: {
    versionId?: string;
    settings: Readonly<Record<string, number>>;
    /** `lubeId` points into the user's lube list; `name` is kept so the entry reads after the lube is deleted. */
    lubes?: readonly { lubeId?: string; name: string; drops: number }[];
  };
  /** Id of the reconstructed SolveRecord, when the solve was filmed. */
  recordId?: string;
  /** Every move of the solve, when an input could see them. */
  reconstruction?: Reconstruction;
}

/** Where the moves of a solve came from. */
/** Where a solve's moves came from: `archive` is a human reconstruction from a public archive. */
export type MoveSource = 'virtual' | 'smartcube' | 'video' | 'archive';

export interface Reconstruction {
  source: MoveSource;
  /** Times in ms from the timer start, which is the first move's start. */
  moves: TimedMove[];
  /** Timer-start offset on the original video clock for imported standalone results; absent on existing reconstructions. */
  videoStartMs?: number;
}

export interface Session {
  id: string;
  name: string;
  event: EventId;
  createdAt: number;
  /** Oldest first. */
  solves: readonly Solve[];
}

export function createSession(fields: Omit<Session, 'solves'> & { solves?: readonly Solve[] }): Session {
  return { ...fields, solves: fields.solves ?? [] };
}

export const addSolve = (session: Session, solve: Solve): Session => ({
  ...session,
  solves: [...session.solves, solve],
});

/** Applies a patch to one solve. Ids cannot be changed. Unknown ids leave the session unchanged. */
export function updateSolve(session: Session, id: string, patch: Partial<Omit<Solve, 'id'>>): Session {
  const index = session.solves.findIndex((s) => s.id === id);
  if (index < 0) return session;
  const solves = session.solves.slice();
  solves[index] = { ...solves[index]!, ...patch, id };
  return { ...session, solves };
}

export function removeSolve(session: Session, id: string): Session {
  const solves = session.solves.filter((s) => s.id !== id);
  return solves.length === session.solves.length ? session : { ...session, solves };
}

/** Moves solves into another session, keeping both in chronological order. */
export function moveSolves(from: Session, to: Session, ids: ReadonlySet<string>): [Session, Session] {
  const moving = from.solves.filter((s) => ids.has(s.id));
  if (moving.length === 0) return [from, to];
  return [
    { ...from, solves: from.solves.filter((s) => !ids.has(s.id)) },
    { ...to, solves: [...to.solves, ...moving].sort((a, b) => a.finishedAt - b.finishedAt) },
  ];
}
