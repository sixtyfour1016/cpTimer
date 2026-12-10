import { expect, it } from 'vitest';
import { SOLVED_FACELETS, type FrameObservation } from '@cube/contracts';
import { CAM } from '@cube/decoder';
import { applyMoves, parseAlg } from '@cube/engine';
import { classifyFinish, finishPenaltyPatch } from '../src/camera/finish-penalty.js';

const stop = 1_000;
const one = applyMoves(SOLVED_FACELETS, parseAlg('U'));
const more = applyMoves(SOLVED_FACELETS, parseAlg('U R'));
const seen = (state: string, times: number[], sides = 3): FrameObservation[] => times.map((tMs, frame) => ({
  tMs, frame, cubeFound: true, motion: [],
  sides: (['up', 'right', 'front'] as const).slice(0, sides).map((side, f) => ({ side,
    stickers: Array.from({length: 9}, (_, i) => ({ color: ({ U:'W', R:'R', F:'G', D:'Y', L:'O', B:'B' } as const)[state[CAM[0]![f * 9 + i]!]! as 'U'], confidence: 1 })),
  })),
}));

it('does not penalize a last move settled during the practice grace window', () => {
  expect(classifyFinish([...seen(one, [850, 900, 960]), ...seen(SOLVED_FACELETS, [1230, 1264, 1300])], stop, [one, SOLVED_FACELETS])).toBe('OK');
});

it('distinguishes one move remaining at the deadline from more than one', () => {
  const end = [2400, 2460, 2510];
  expect(classifyFinish(seen(one, end), stop, [one])).toBe('+2');
  expect(classifyFinish(seen(more, end), stop, [more])).toBe('DNF');
});

it('calls DNF if clear footage shows more than one move was needed after the stop even though the replay ends solved', () => {
  const frames = [...seen(more, [1200, 1240, 1280]), ...seen(one, [1400, 1434, 1470]), ...seen(SOLVED_FACELETS, [1550, 1590, 1630])];
  expect(classifyFinish(frames, stop, [more, one, SOLVED_FACELETS])).toBe('DNF');
});

it('does not guess a penalty for short footage or a hidden finish', () => {
  expect(classifyFinish(seen(one, [1200, 1300, 1400]), stop, [one])).toBeNull();
  expect(classifyFinish(seen(more, [2400, 2460, 2510], 1), stop, [more])).toBeNull();
  expect(classifyFinish(seen(SOLVED_FACELETS, [2500, 2534, 2570]), stop, [one])).toBeNull();
});

it('preserves manual and legacy penalties, and restores the inspection result when new evidence clears a video penalty', () => {
  expect(finishPenaltyPatch({ penalty: 'OK', penaltyManual: true }, 'DNF')).toEqual({});
  expect(finishPenaltyPatch({ penalty: '+2' }, 'OK')).toEqual({});
  expect(finishPenaltyPatch({ penalty: '+2' }, 'DNF')).toEqual({});
  expect(finishPenaltyPatch({ penalty: '+2', penaltyManual: false }, 'DNF')).toEqual({ penalty: 'DNF', videoPenalty: { base: '+2', applied: 'DNF' } });
  const row = { penalty: 'DNF', videoPenalty: { base: '+2', applied: 'DNF' } } as const;
  expect(finishPenaltyPatch(row, 'OK')).toEqual({ penalty: '+2', videoPenalty: undefined });
  expect(finishPenaltyPatch(row, null)).toEqual({});
});
