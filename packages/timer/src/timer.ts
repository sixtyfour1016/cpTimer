/**
 * The timing state machine behind the spacebar (or touch) timer.
 *
 * It is a pure reducer: `step(state, event, config)` returns the next state
 * and, when a solve just stopped, the finished solve. Each event carries its
 * own timestamp, so the machine never reads a clock and tests replay exact
 * sequences. The UI owns the clock (performance.now()), the key listeners,
 * and redraws.
 *
 * Flow without inspection:
 *   idle --press--> holding --release (held >= holdMs)--> running --press--> idle (+ finished)
 *                           --release (too early)-------> idle
 *
 * Flow with inspection: release from idle starts inspection; holding and
 * releasing during inspection starts the solve, with the inspection penalty.
 *   idle --press/release--> inspecting --press--> holding --release--> running
 *
 * The release that follows a stopping press is swallowed, so stopping never
 * starts the next inspection by accident.
 */
import { WCA_INSPECTION, inspectionPenalty, type InspectionRules } from './inspection.js';
import type { Penalty, Result } from './result.js';

export interface TimerConfig {
  /** null turns inspection off. */
  inspection: InspectionRules | null;
  /** How long the key must be held before releasing starts the timer. */
  holdMs: number;
  /** Misfire guard: presses this soon after the start do not stop the timer. */
  minSolveMs?: number;
}

export const DEFAULT_TIMER_CONFIG: TimerConfig = { inspection: WCA_INSPECTION, holdMs: 300, minSolveMs: 0 };

export type TimerState =
  | {
      phase: 'idle';
      /**
       * What the key currently held down will do on release: `start` begins
       * inspection, `swallow` is the press that just stopped a solve.
       */
      onRelease: 'nothing' | 'start' | 'swallow';
    }
  | { phase: 'inspecting'; inspectionStartMs: number }
  | { phase: 'holding'; holdStartMs: number; inspectionStartMs: number | null }
  | { phase: 'running'; startMs: number; inspectionStartMs: number | null; inspectionPenalty: Penalty };

export type TimerEvent =
  | { type: 'press'; atMs: number }
  | { type: 'release'; atMs: number }
  /** Escape: abandon whatever is in progress without recording anything. */
  | { type: 'cancel'; atMs: number };

export interface FinishedSolve {
  /** Raw time and the penalty earned in inspection. */
  result: Result;
  startMs: number;
  stopMs: number;
  /** How long inspection took, or null if inspection was off. */
  inspectionMs: number | null;
}

export interface Transition {
  state: TimerState;
  finished: FinishedSolve | null;
}

export const INITIAL_TIMER_STATE: TimerState = { phase: 'idle', onRelease: 'nothing' };

const IDLE: TimerState = INITIAL_TIMER_STATE;
const next = (state: TimerState): Transition => ({ state, finished: null });

export function step(state: TimerState, event: TimerEvent, config: TimerConfig = DEFAULT_TIMER_CONFIG): Transition {
  if (event.type === 'cancel') return next(IDLE);
  const t = event.atMs;

  switch (state.phase) {
    case 'idle':
      if (event.type === 'press') {
        // Key auto-repeat sends more presses while held; only the first counts.
        if (state.onRelease !== 'nothing') return next(state);
        return config.inspection
          ? next({ phase: 'idle', onRelease: 'start' })
          : next({ phase: 'holding', holdStartMs: t, inspectionStartMs: null });
      }
      return state.onRelease === 'start' && config.inspection
        ? next({ phase: 'inspecting', inspectionStartMs: t })
        : next(IDLE);

    case 'inspecting':
      return event.type === 'press'
        ? next({ phase: 'holding', holdStartMs: t, inspectionStartMs: state.inspectionStartMs })
        : next(state);

    case 'holding': {
      if (event.type === 'press') return next(state);
      if (t - state.holdStartMs < config.holdMs) {
        return next(
          state.inspectionStartMs === null ? IDLE : { phase: 'inspecting', inspectionStartMs: state.inspectionStartMs },
        );
      }
      const penalty =
        state.inspectionStartMs === null || !config.inspection
          ? 'OK'
          : inspectionPenalty(t - state.inspectionStartMs, config.inspection);
      return next({
        phase: 'running',
        startMs: t,
        inspectionStartMs: state.inspectionStartMs,
        inspectionPenalty: penalty,
      });
    }

    case 'running':
      if (event.type === 'release' || t - state.startMs < (config.minSolveMs ?? 0)) return next(state);
      return {
        state: { phase: 'idle', onRelease: 'swallow' },
        finished: {
          result: { timeMs: Math.max(0, t - state.startMs), penalty: state.inspectionPenalty },
          startMs: state.startMs,
          stopMs: t,
          inspectionMs: state.inspectionStartMs === null ? null : state.startMs - state.inspectionStartMs,
        },
      };
  }
}

/** True while holding long enough that releasing would start the timer (the "green" state). */
export function isReady(state: TimerState, nowMs: number, config: TimerConfig = DEFAULT_TIMER_CONFIG): boolean {
  return state.phase === 'holding' && nowMs - state.holdStartMs >= config.holdMs;
}

/** Elapsed solve time while running, elapsed inspection while inspecting or holding in inspection. */
export function elapsedMs(state: TimerState, nowMs: number): number | null {
  switch (state.phase) {
    case 'running':
      return nowMs - state.startMs;
    case 'inspecting':
    case 'holding':
      return state.inspectionStartMs === null ? null : nowMs - state.inspectionStartMs;
    case 'idle':
      return null;
  }
}
