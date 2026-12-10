/**
 * The solve record: the single format every analysis feature reads, whether
 * the moves came from video, a smart cube, or ground truth.
 */
import type { ColorScheme, FaceletString, TimedMove } from './cube.js';

export type SolveSource = 'video' | 'smartcube' | 'synthetic' | 'manual';

/** All times in ms from the start of the recording. */
export interface SolveEvents {
  inspectionStartMs?: number;
  pickupMs?: number;
  firstTurnMs?: number;
  lastTurnMs?: number;
  putDownMs?: number;
  timerStartMs?: number;
  timerStopMs?: number;
}

export interface SolveRecord {
  id: string;
  source: SolveSource;
  /** WCA notation, e.g. "R U R' U' ...". */
  scramble: string;
  /** State after the scramble, in the reference orientation (see cube.ts). */
  startState: FaceletString;
  /** Every turn including rotations, in order. */
  moves: TimedMove[];
  events: SolveEvents;
  endState: FaceletString;
  solved: boolean;
}

export type Method = 'CFOP' | 'Roux' | 'ZZ';

export interface StepSplit {
  method: Method;
  /** e.g. 'cross', 'f2l-1' .. 'f2l-4', 'oll', 'pll', 'auf'. */
  step: string;
  startMs: number;
  endMs: number;
  /** From the end of the previous step to the first move that makes progress on this one. */
  recognitionMs: number;
  /** From that first move to the step's completion. */
  executionMs: number;
  moveCount: number;
  /** e.g. 'T-perm', 'OLL 27', F2L slot 'FR'. */
  caseName?: string;
}

/** Metadata stored next to every recorded or generated solve in a dataset. */
export interface SolveMeta {
  id: string;
  source: SolveSource;
  scramble: string;
  colorScheme: ColorScheme;
  fps: number;
  width: number;
  height: number;
  /** Relative path of the video inside the solve folder. */
  video: string;
  events: SolveEvents;
  /** Free-form generator settings (synthetic) or camera notes (real). */
  notes?: Record<string, unknown>;
}

/** Ground truth for a solve, stored as truth.json. */
export interface GroundTruth {
  id: string;
  moves: TimedMove[];
}
