/**
 * The scramble queue as a pure reducer: history for previous(), generated
 * scrambles waiting ahead, and pasted custom scrambles.
 *
 * Each event or scramble-type switch starts a new epoch; results from an older epoch are
 * dropped, so a slow 7x7 scramble can never appear in a 2x2 session.
 */
const AHEAD = 3;
const KEEP = 50;
const MAX_FAILURES = 3;

export interface QueueState {
  epoch: number;
  /** Scrambles already shown, oldest first; `index` points at the current one. */
  history: string[];
  index: number;
  /** Generated or pasted scrambles waiting to be shown. */
  upcoming: string[];
  /** Generations started and not yet finished in this epoch. */
  pending: number;
  /** Failed generations this epoch; after MAX_FAILURES we stop retrying. */
  failures: number;
}

export type QueueAction =
  /** `saved`: the scramble that was on screen before a page reload, shown again first. */
  | { type: 'reset'; saved?: string }
  | { type: 'requested'; count: number }
  | { type: 'generated'; epoch: number; scramble: string }
  | { type: 'failed'; epoch: number }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'custom'; scrambles: string[] };

export const initialQueue: QueueState = { epoch: 0, history: [], index: -1, upcoming: [], pending: 0, failures: 0 };

export function queueReducer(s: QueueState, a: QueueAction): QueueState {
  switch (a.type) {
    case 'reset':
      return a.saved ? { ...initialQueue, epoch: s.epoch + 1, history: [a.saved], index: 0 } : { ...initialQueue, epoch: s.epoch + 1 };
    case 'requested':
      return { ...s, pending: s.pending + a.count };
    case 'failed':
      return a.epoch === s.epoch ? { ...s, pending: s.pending - 1, failures: s.failures + 1 } : s;
    case 'generated': {
      if (a.epoch !== s.epoch) return s;
      const pending = s.pending - 1;
      // The first scramble for an event goes straight on screen.
      if (s.index < 0) return { ...s, pending, history: [a.scramble], index: 0 };
      return { ...s, pending, upcoming: [...s.upcoming, a.scramble] };
    }
    case 'next': {
      if (s.index < s.history.length - 1) return { ...s, index: s.index + 1 };
      const [head, ...rest] = s.upcoming;
      if (head === undefined) return s;
      const history = [...s.history, head].slice(-KEEP);
      return { ...s, history, index: history.length - 1, upcoming: rest };
    }
    case 'previous':
      return s.index > 0 ? { ...s, index: s.index - 1 } : s;
    case 'custom': {
      const [head, ...rest] = a.scrambles;
      if (head === undefined) return s;
      const history = [...s.history.slice(0, s.index + 1), head].slice(-KEEP);
      return { ...s, history, index: history.length - 1, upcoming: [...rest, ...s.upcoming] };
    }
  }
}

/** How many more generations to start so AHEAD scrambles wait behind the current one. */
export const missing = (s: QueueState): number =>
  s.failures >= MAX_FAILURES ? 0 : Math.max(0, AHEAD + (s.index < 0 ? 1 : 0) - s.upcoming.length - s.pending);
