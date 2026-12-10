import type { TimedMove } from '@cube/contracts';
import { applyMoves, formatMove, isRotation, isSolved, parseAlg } from '@cube/engine';
import { SOLVED_FACELETS } from '@cube/contracts';
import type { Orientation } from '../cube3d/pov.js';
import { gripOf } from '../cube3d/pov.js';

export interface ImportOrientation {
  top: 'W' | 'Y' | 'G' | 'B' | 'R' | 'O';
  front: 'W' | 'Y' | 'G' | 'B' | 'R' | 'O';
}

export interface StandaloneImport {
  moves: TimedMove[];
  videoStartMs: number;
  orientation: ImportOrientation;
}

const COLOUR_OF_FACE: Record<string, ImportOrientation['top']> = {
  U: 'W', D: 'Y', F: 'G', B: 'B', R: 'R', L: 'O',
};
const INSPECTION_ROTATION_MS = 80;

/** Parse the published cube-solve-reconstruction v0.1.0 JSON result; reject anything not replay-verified. */
export function importStandaloneReconstruction(
  text: string,
  scramble: string,
  startPose: Orientation,
  videoStartMs: number,
  videoDurationMs: number,
): StandaloneImport {
  if (!Number.isFinite(videoStartMs) || videoStartMs < 0 || !Number.isFinite(videoDurationMs) || videoDurationMs <= 0) {
    throw new Error('The saved recording has invalid time markers');
  }
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    throw new Error('File is not valid JSON');
  }
  if (!isRecord(root) || root.schemaVersion !== 1) throw new Error('Unsupported reconstructor result (expected schemaVersion 1)');
  if (!isRecord(root.input) || typeof root.input.scramble !== 'string' || root.input.scramble !== scramble) {
    throw new Error('The result scramble does not exactly match this solve');
  }
  const expected = expectedOrientation(startPose);
  if (!isRecord(root.input.orientation)
    || root.input.orientation.top !== expected.top
    || root.input.orientation.front !== expected.front) {
    throw new Error(`Initial orientation mismatch (expected ${expected.top} up, ${expected.front} toward you)`);
  }
  if (root.solved !== true || !isRecord(root.replayVerification)
    || root.replayVerification.passed !== true || root.replayVerification.productionWorkerPassed !== true) {
    throw new Error('The reconstructor did not report a successful production replay verification');
  }
  if (!Array.isArray(root.moves) || root.moves.length === 0) throw new Error('The result contains no moves');

  const moves: TimedMove[] = [];
  let previousTime = -Infinity;
  for (let i = 0; i < root.moves.length; i++) {
    const item = root.moves[i];
    if (!isRecord(item) || item.index !== i || typeof item.move !== 'string'
      || typeof item.family !== 'string' || typeof item.amount !== 'number'
      || typeof item.rotation !== 'boolean' || typeof item.tMs !== 'number' || !Number.isFinite(item.tMs)) {
      throw new Error(`Move ${i + 1} has invalid fields`);
    }
    let parsed;
    try {
      parsed = parseAlg(item.move);
    } catch {
      throw new Error(`Move ${i + 1} has invalid notation`);
    }
    if (parsed.length !== 1 || formatMove(parsed[0]!) !== item.move
      || parsed[0]!.family !== item.family || parsed[0]!.amount !== item.amount
      || isRotation(parsed[0]!) !== item.rotation) {
      throw new Error(`Move ${i + 1} has inconsistent notation or rotation metadata`);
    }
    if (item.tMs < 0 || item.tMs > videoDurationMs || item.tMs < previousTime) {
      throw new Error(`Move ${i + 1} is outside the recording or out of timestamp order`);
    }
    const relativeMs = item.tMs - videoStartMs;
    if (relativeMs < 0 && !item.rotation) throw new Error(`Move ${i + 1} is a turn before the timer started`);
    moves.push({
      move: parsed[0]!,
      startMs: item.rotation ? relativeMs : Math.max(0, relativeMs - INSPECTION_ROTATION_MS),
      endMs: relativeMs,
      confidence: 1,
    });
    previousTime = item.tMs;
  }

  let replay;
  try {
    replay = applyMoves(SOLVED_FACELETS, [...parseAlg(scramble), ...moves.map(({ move }) => move)]);
  } catch {
    throw new Error('The scramble or move sequence is not valid cube notation');
  }
  if (!isSolved(replay)) throw new Error('The result does not solve this exact scramble when replayed');

  return { moves, videoStartMs, orientation: expected };
}

function expectedOrientation(pose: Orientation): ImportOrientation {
  const grip = gripOf(pose);
  return { top: COLOUR_OF_FACE[grip.top] as ImportOrientation['top'], front: COLOUR_OF_FACE[grip.front] as ImportOrientation['front'] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
