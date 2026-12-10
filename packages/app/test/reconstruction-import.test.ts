import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, formatMove, isSolved, parseAlg } from '@cube/engine';
import { DEFAULT_START } from '../src/cube3d/pov.js';
import { importStandaloneReconstruction } from '../src/camera/reconstruction-import.js';

function result(moves: string[], tMs: number[] = moves.map((_, i) => 1_100 + i * 40)) {
  return {
    schemaVersion: 1,
    input: { scramble: 'R', orientation: { top: 'Y', front: 'B' }, provider: 'cpu', preset: 'standard' },
    summary: { frames: 10, detectedFrames: 10, videoFramesObserved: 10 },
    solved: true,
    replayVerification: { passed: true, productionWorkerPassed: true, method: 'test' },
    moves: moves.map((notation, index) => {
      const move = parseAlg(notation)[0]!;
      return { index, move: notation, family: move.family, amount: move.amount, tMs: tMs[index], rotation: 'xyz'.includes(move.family) };
    }),
  };
}

const startPose = DEFAULT_START; // yellow up, blue toward the solver
const scramble = 'R';

describe('standalone reconstructor v0.1.0 importer', () => {
  it('validates exact replay, orientation, ordered moves and preserves the video timebase and rotations', () => {
    const raw = result(["R'", 'x'], [1_100, 1_140]);
    const imported = importStandaloneReconstruction(JSON.stringify(raw), scramble, startPose, 1_000, 2_000);
    expect(imported.videoStartMs).toBe(1_000);
    expect(imported.orientation).toEqual({ top: 'Y', front: 'B' });
    expect(imported.moves.map(({ move }) => formatMove(move))).toEqual(["R'", 'x']);
    expect(imported.moves.map(({ endMs }) => endMs)).toEqual([100, 140]);
    expect(imported.moves[1]!.startMs).toBe(140);
    expect(isSolved(applyMoves(SOLVED_FACELETS, [...parseAlg(scramble), ...imported.moves.map(({ move }) => move)])))
      .toBe(true); // replay preserves the final whole-cube rotation instead of stripping it
  });

  it('rejects even notation-equivalent but non-identical scramble strings', () => {
    expect(() => importStandaloneReconstruction(JSON.stringify(result(["R'", 'x'])), "R ", startPose, 1_000, 2_000))
      .toThrow(/exactly match/);
  });

  it('rejects an initial-grip mismatch', () => {
    const raw = result(["R'", 'x']);
    raw.input.orientation.front = 'G';
    expect(() => importStandaloneReconstruction(JSON.stringify(raw), scramble, startPose, 1_000, 2_000))
      .toThrow(/orientation mismatch/);
  });

  it('rejects a result without both standalone replay checks', () => {
    const raw = result(["R'", 'x']);
    raw.replayVerification.passed = false;
    expect(() => importStandaloneReconstruction(JSON.stringify(raw), scramble, startPose, 1_000, 2_000))
      .toThrow(/successful production replay/);
  });

  it('rejects reordered timestamps and inconsistent rotation flags', () => {
    const ordered = result(["R'", 'x'], [1_140, 1_100]);
    expect(() => importStandaloneReconstruction(JSON.stringify(ordered), scramble, startPose, 1_000, 2_000))
      .toThrow(/timestamp order/);
    const flagged = result(["R'", 'x']);
    flagged.moves[1]!.rotation = false;
    expect(() => importStandaloneReconstruction(JSON.stringify(flagged), scramble, startPose, 1_000, 2_000))
      .toThrow(/rotation metadata/);
  });

  it('replays the exact scramble locally instead of trusting result claims', () => {
    const raw = result(["R'"]);
    raw.moves[0]!.move = 'U';
    raw.moves[0]!.family = 'U';
    raw.moves[0]!.amount = 1;
    expect(() => importStandaloneReconstruction(JSON.stringify(raw), scramble, startPose, 1_000, 2_000))
      .toThrow(/does not solve this exact scramble/);
  });

  it('preserves inspection rotations on the video clock before timer start and rejects a turn there', () => {
    const rotationFirst = result(['x', "x'", "R'"], [900, 950, 1_100]);
    const imported = importStandaloneReconstruction(JSON.stringify(rotationFirst), scramble, startPose, 1_000, 2_000);
    expect(imported.moves.slice(0, 2).map(({ endMs }) => endMs)).toEqual([-100, -50]);
    expect(imported.moves.slice(0, 2).map(({ move }) => move.family)).toEqual(['x', 'x']);
    const turnBeforeStart = result(["R'", 'x'], [950, 1_100]);
    expect(() => importStandaloneReconstruction(JSON.stringify(turnBeforeStart), scramble, startPose, 1_000, 2_000))
      .toThrow(/turn before the timer started/);
  });
});