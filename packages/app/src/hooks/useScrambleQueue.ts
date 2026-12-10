/**
 * Scrambles with history: scrambles of the chosen type (by default the
 * official random-state scramble from cubing.js, whose solvers run in a Web
 * Worker; practice types are in ../scramble), kept a few ahead so the next is ready the
 * moment the timer stops. Earlier scrambles stay reachable with previous().
 * Pasted custom scrambles are shown before generated ones.
 */
import { useCallback, useEffect, useReducer } from 'react';
import type { EventId } from '@cube/timer';
import { generateScramble, resolveScrambleType } from '../scramble/index.js';
import { initialQueue, missing, queueReducer } from './scrambleQueue.js';

export interface ScrambleQueue {
  /** null while the first scramble is generating. */
  scramble: string | null;
  canGoBack: boolean;
  next: () => void;
  previous: () => void;
  /** Queue scrambles typed or pasted by the user, one per line. */
  setCustom: (scrambles: string[]) => void;
}

function readSaved(key: string): string | undefined {
  try { return localStorage.getItem(key) ?? undefined; } catch { return undefined; }
}

/** `typeId` is a scramble type of the event; anything it does not offer means the WCA scramble. */
export function useScrambleQueue(event: EventId, typeId?: string): ScrambleQueue {
  const [state, dispatch] = useReducer(queueReducer, initialQueue);
  const type = resolveScrambleType(event, typeId);

  // A new event or type starts a new epoch: queued and in-flight scrambles of the old one are dropped.
  // The scramble on screen survives a reload (you may already have scrambled the cube with it).
  const key = `cube-timer:scramble:${event}:${type}`;
  useEffect(() => dispatch({ type: 'reset', saved: readSaved(key) }), [key]);
  const current = state.history[state.index];
  useEffect(() => {
    if (current === undefined || state.epoch === 0) return;
    try { localStorage.setItem(key, current); } catch { /* storage unavailable: the scramble just won't survive a reload */ }
  }, [key, current, state.epoch]);

  const count = missing(state);
  const { epoch } = state;
  useEffect(() => {
    if (count === 0 || epoch === 0) return;
    dispatch({ type: 'requested', count });
    for (let i = 0; i < count; i++) {
      generateScramble(event, type).then(
        (scramble) => dispatch({ type: 'generated', epoch, scramble }),
        (err: unknown) => {
          console.error('scramble generation failed', err);
          dispatch({ type: 'failed', epoch });
        },
      );
    }
  }, [event, type, epoch, count]);

  return {
    scramble: state.history[state.index] ?? null,
    canGoBack: state.index > 0,
    next: useCallback(() => dispatch({ type: 'next' }), []),
    previous: useCallback(() => dispatch({ type: 'previous' }), []),
    setCustom: useCallback((scrambles: string[]) => dispatch({ type: 'custom', scrambles }), []),
  };
}
