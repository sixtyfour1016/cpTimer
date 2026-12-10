/**
 * Connects the pure timer state machine (@cube/timer) to the keyboard,
 * touch and the screen.
 *
 * Event timestamps come from `event.timeStamp`, the moment the browser
 * received the input, not from when the handler happened to run, so a busy
 * main thread cannot add time to a solve. The display redraws on
 * requestAnimationFrame only while something is moving.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import {
  INITIAL_TIMER_STATE,
  calloutsBetween,
  elapsedMs,
  step,
  type FinishedSolve,
  type TimerConfig,
  type TimerEvent,
  type TimerState,
} from '@cube/timer';

export interface TimerView {
  state: TimerState;
  /** performance.now() at the last redraw. */
  now: number;
  /** Spread onto the element that takes touch and mouse input. */
  surface: {
    onPointerDown: (e: PointerEvent) => void;
    onPointerUp: (e: PointerEvent) => void;
  };
}

export interface TimerOptions {
  config: TimerConfig;
  onFinish: (solve: FinishedSolve) => void;
  /** Called with each inspection callout as it is crossed, in ms (8000, 12000). */
  onCallout?: (ms: number) => void;
  /** Stops listening, e.g. while a dialog is open. */
  disabled?: boolean;
}

export function useTimer({ config, onFinish, onCallout, disabled = false }: TimerOptions): TimerView {
  const [state, setState] = useState<TimerState>(INITIAL_TIMER_STATE);
  const [now, setNow] = useState(() => performance.now());

  // Input handlers need the latest values synchronously, between renders.
  const stateRef = useRef(state);
  const latest = useRef({ config, onFinish, onCallout });
  latest.current = { config, onFinish, onCallout };

  /** `dnf` marks a solve this event finishes as a DNF (csTimer's Escape while running). */
  const dispatch = useCallback((event: TimerEvent, dnf = false) => {
    const { state: next, finished } = step(stateRef.current, event, latest.current.config);
    if (next === stateRef.current) return;
    stateRef.current = next;
    setState(next);
    setNow(event.atMs);
    if (finished) latest.current.onFinish(dnf ? { ...finished, result: { ...finished.result, penalty: 'DNF' } } : finished);
  }, []);

  // Keyboard, as in csTimer: Space starts; any key stops a running solve;
  // Escape stops it as a DNF, or cancels inspection or the hold. Space belongs
  // to the timer unless you are typing: a focused button or menu (say, the
  // session you just picked) lets go of focus instead of being pressed.
  useEffect(() => {
    if (disabled) return;
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const running = stateRef.current.phase === 'running';
      if (e.key === 'Escape') {
        if (!running) return dispatch({ type: 'cancel', atMs: e.timeStamp });
        e.preventDefault();
        return dispatch({ type: 'press', atMs: e.timeStamp }, true);
      }
      if (e.code !== 'Space' && !running) return;
      e.preventDefault();
      if (e.target instanceof HTMLElement && e.target !== document.body) e.target.blur();
      dispatch({ type: 'press', atMs: e.timeStamp });
    };
    const up = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      // Letting go of the key that stopped the timer (any key) re-arms Space.
      const s = stateRef.current;
      if (e.code !== 'Space' && !(s.phase === 'idle' && s.onRelease === 'swallow')) return;
      e.preventDefault();
      dispatch({ type: 'release', atMs: e.timeStamp });
    };
    // Capture, so a focused control never sees the key.
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, [dispatch, disabled]);

  // Redraw every frame while inspecting, holding or running, and fire callouts.
  useEffect(() => {
    if (state.phase === 'idle') return;
    let frame = 0;
    let lastElapsed = elapsedMs(state, performance.now()) ?? 0;
    const tick = (t: number) => {
      setNow(t);
      const elapsed = elapsedMs(stateRef.current, t);
      if (elapsed !== null && stateRef.current.phase !== 'running' && latest.current.config.inspection) {
        for (const c of calloutsBetween(lastElapsed, elapsed, latest.current.config.inspection)) {
          latest.current.onCallout?.(c);
        }
        lastElapsed = elapsed;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [state]);

  const onPointerDown = useCallback(
    (e: PointerEvent) => {
      if (disabled || e.button !== 0) return;
      e.preventDefault();
      // Keep receiving the release even if the finger slides off the surface.
      e.currentTarget.setPointerCapture(e.pointerId);
      dispatch({ type: 'press', atMs: e.timeStamp });
    },
    [dispatch, disabled],
  );
  const onPointerUp = useCallback(
    (e: PointerEvent) => {
      if (disabled || e.button !== 0) return;
      dispatch({ type: 'release', atMs: e.timeStamp });
    },
    [dispatch, disabled],
  );

  return { state, now, surface: { onPointerDown, onPointerUp } };
}

const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'reset', 'submit']);

/** A field where Space types a space. */
export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)));
