import { expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FrameObservation } from '@cube/contracts';
import { checkScramble, startScrambleCheck } from '@cube/decoder';
import { applyMoves, parseAlg } from '@cube/engine';
import { ScrambleCheck } from '../src/camera/ScrambleCheck.js';
import { calibrationReference, cameraToCuber, projectCuberTrack, SOLVED_CUBE } from '../src/camera/camera-pose-track.js';
import { combine, gripOf, inverse, viewPose } from '../src/cube3d/pov.js';

const frames = (r: number, state = SOLVED_CUBE) => Array.from({length: 10}, (_, i) => ({
  frame: i, tMs: i * 34, cubeFound: true, poseRvec: [r, 0, 0],
  sides: (['up', 'right', 'front'] as const).map((side, f) => ({side, stickers: Array.from({length: 9}, (_, j) => ({ color: ({U:'W', R:'R', F:'G', D:'Y', L:'O', B:'B'} as Record<string,string>)[state[f * 9 + j]!], confidence: 1 }))})),
})) as FrameObservation[];

it('calibrates once against a solved cube and preserves a different starting hold and its exact tilt', () => {
  const ref = calibrationReference(frames(Math.PI / 2))!;
  const eyes = viewPose({ pitch: -23, yaw: 9 });
  const offset = cameraToCuber(ref, eyes);
  const different = viewPose({pitch: 155, yaw: 9});
  const track = projectCuberTrack([{tMs: 0, q: combine(inverse(offset), different)}], offset);
  expect(gripOf(track[0]!.q)).toEqual({top:'D',front:'B'});
  track[0]!.q.forEach((v, i) => expect(v).toBeCloseTo(different[i]!, 8));
});

it('rejects insufficient, moving, and unsolved calibration captures', () => {
  expect(calibrationReference(frames(Math.PI / 2).slice(0, 2))).toBeUndefined();
  expect(calibrationReference([...frames(Math.PI / 2).slice(0, 5), ...frames(Math.PI * .8).slice(5)])).toBeUndefined();
  expect(calibrationReference(frames(Math.PI / 2, applyMoves(SOLVED_CUBE, parseAlg('R U'))))).toBeUndefined();
});

it('gets a table reference from the checked scramble without requiring a solved cube', () => {
  const state = applyMoves(SOLVED_CUBE, parseAlg("R U F2 L D'"));
  const clip = frames(Math.PI / 2, state);
  expect(calibrationReference(clip, state)).toEqual(calibrationReference(frames(Math.PI / 2)));
  expect(calibrationReference(clip, applyMoves(state, parseAlg('U')))).toBeUndefined();
});

it('rejects a table capture that shows just one face, even if it has several colors', () => {
  const state = applyMoves(SOLVED_CUBE, parseAlg('R U F2 L D'));
  const clip = frames(Math.PI / 2, state).map((o) => ({ ...o, sides: o.sides.slice(0, 1) }));
  expect(calibrationReference(clip, state)).toBeUndefined();
});

it('offers table calibration from a successful scramble check, not while scrambling or before a verdict', () => {
  const result = checkScramble(startScrambleCheck('R U F'));
  const render = (status: typeof result.status, scrambling = false) => renderToStaticMarkup(createElement(ScrambleCheck, {
    view: {status: 'running', result: {...result, status}, scrambling},
    calibration: {ready: false, open: () => {}},
  }));
  expect(render('ok')).toContain('Calibrate POV');
  expect(render('ok', true)).not.toContain('Calibrate POV');
  expect(render('wrong')).not.toContain('Calibrate POV');
  expect(render(result.status)).not.toContain('Calibrate POV');
});
