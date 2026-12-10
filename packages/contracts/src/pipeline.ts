/**
 * Function signatures each module must export. Packages implement these;
 * the integration stage wires them together.
 */
import type { FaceletString, Move, TimedMove } from './cube.js';
import type { Calibration, FrameObservation } from './observation.js';
import type { Method, SolveRecord, StepSplit } from './solve.js';

/** Raw RGBA frame, same layout as the browser's ImageData. */
export interface RawFrame {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** packages/vision */
export type ObserveFn = (frame: RawFrame, tMs: number, frameIndex: number, calibration: Calibration) => FrameObservation;

export interface DecodeInput {
  scramble: string;
  observations: FrameObservation[];
  /** True when the timer was stopped normally, so the end state should be solved. */
  expectSolved: boolean;
}

export interface DecodeResult {
  moves: TimedMove[];
  endState: FaceletString;
  solved: boolean;
  /** Human-readable trace for debugging and failure analysis. */
  log: string[];
}

/** packages/decoder */
export type DecodeFn = (input: DecodeInput) => DecodeResult;

/** packages/engine: the subset other packages rely on. */
export interface Engine {
  parseAlg(alg: string): Move[];
  formatAlg(moves: Move[]): string;
  applyMoves(state: FaceletString, moves: Move[]): FaceletString;
  isSolved(state: FaceletString): boolean;
  segment(record: SolveRecord, method: Method): StepSplit[];
}

/** packages/eval: scores one decoded solve against ground truth. */
export interface SolveScore {
  id: string;
  /** Fraction of ground-truth moves matched in order (after alignment). */
  moveAccuracy: number;
  /** Levenshtein distance in moves = edits a user would make. */
  editDistance: number;
  reachedSolved: boolean;
  /** Mean absolute error of CFOP step boundaries, ms. */
  splitErrorMs?: number;
  tps: number;
  runtimeMs: number;
}
