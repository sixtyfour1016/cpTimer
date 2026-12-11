import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReconstructionStatusNotices } from '../src/components/ReconstructionStatusNotices.js';
import type { Move } from '@cube/contracts';
import { cameraMove } from '@cube/decoder';
import { applyMoves, formatAlg, invertAlg, parseAlg } from '@cube/engine';
import type { SolveRow } from '../src/data/db.js';
import { gripOf, gripPose } from '../src/cube3d/pov.js';
import { deriveSavedReconstructionPresentation } from '../src/components/saved-reconstruction-presentation.js';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const alg = parseAlg("U R U' R'");
const scramble = formatAlg(invertAlg(alg));
const yellowUp = [...Array(24).keys()].find((i) => {
  const grip = gripOf(gripPose(i));
  return grip.top === 'D' && grip.front === 'F';
})!;
const otherFront = [...Array(24).keys()].find((i) => {
  const grip = gripOf(gripPose(i));
  return grip.top === 'D' && grip.front === 'R';
})!;
const initial = applyMoves(SOLVED, parseAlg(scramble));
const canonical = {
  moves: alg.map((move, i) => ({ move, tMs: (i + 1) * 100, rot: 0 })),
  states: alg.reduce<string[]>((states, move) => [...states, applyMoves(states.at(-1)!, [move])], [initial]),
  solved: true,
  startGrip: 0,
  referenceTop: 'D' as const,
};

it('regenerates saved notation and warning indices from canonical transitions without video rerun', () => {
  const cachedNotation = alg.map((move, i) => ({ move: cameraMove(move, otherFront), startMs: i * 100, endMs: (i + 1) * 100, confidence: 0.9 }));
  const solve: SolveRow = {
    id: 'saved-relabel', sessionId: 'fixture', scramble, timeMs: 400, penalty: 'OK', finishedAt: 1,
    cuberPov: gripPose(yellowUp),
    cameraPoses: Array.from({ length: 9 }, (_, i) => ({ tMs: i * 50, q: gripPose(yellowUp) })),
    reconstruction: { source: 'video', moves: cachedNotation },
    canonicalVideoPath: structuredClone(canonical),
    notationMoves: cachedNotation,
    povRelabelStatus: { mode: 'pose-fallback', fallbackMoveIndices: [0, 1, 2, 3] },
  };
  const original = structuredClone(solve);

  const presentation = deriveSavedReconstructionPresentation(solve, 0, []);

  expect(presentation).toBeDefined();
  expect(presentation!.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family))
    .map(({ move }) => move)).toEqual(alg.map((move) => cameraMove(move, yellowUp)));
  expect(presentation!.status).toEqual({ mode: 'current', fallbackMoveIndices: [] });
  expect(presentation!.result.canonicalTimesMs).toEqual([100, 200, 300, 400]);
  expect(solve).toEqual(original);
  expect(presentation!.result.replaySolved).toBe(true);
});

it('describes the saved-row fallback as label reuse rather than blaming pose tracking', () => {
  const solve: SolveRow = {
    id: 'saved-fallback', sessionId: 'fixture', scramble, timeMs: 400, penalty: 'OK', finishedAt: 1,
    reconstruction: { source: 'video', moves: alg.map((move, i) => ({ move, startMs: i * 100, endMs: (i + 1) * 100, confidence: 0.9 })) },
    cuberPov: gripPose(yellowUp),
    canonicalVideoPath: structuredClone(canonical),
  };
  const presentation = deriveSavedReconstructionPresentation(solve, 0, []);
  expect(presentation).toBeDefined();
  expect(presentation!.status.mode).toBe('pose-fallback');
  expect(presentation!.moves.filter(({ move }) => !['x', 'y', 'z'].includes(move.family))
    .map(({ move }) => move)).toEqual(alg.map((move) => cameraMove(move, yellowUp)));
  const markup = renderToStaticMarkup(createElement(ReconstructionStatusNotices, { status: presentation!.status }));
  expect(markup).toContain('The notation reused the last reliably confirmed grip for 4 move labels.');
  expect(markup).not.toContain('Pose did not establish');
});

it('leaves a saved notation override alone when no canonical source is available', () => {
  const override = [{ move: { family: 'x', amount: 2 } as Move, startMs: -1, endMs: -1, confidence: 1 }];
  const solve: SolveRow = {
    id: 'manual-notation', sessionId: 'fixture', scramble, timeMs: 400, penalty: 'OK', finishedAt: 1,
    reconstruction: { source: 'video', moves: override },
    notationMoves: override,
    povRelabelStatus: { mode: 'current', fallbackMoveIndices: [] },
  };
  expect(deriveSavedReconstructionPresentation(solve, 0, [])).toBeUndefined();
});
