import { describe, expect, it } from 'vitest';
import { assignStickerPoints } from '../src/weighted-stickers.js';

const quad = (x: number) => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10]] as const;
const red = (x: number) => ({ x, y: 5, color: 'R' as const, confidence: 0.9 });

describe('assignStickerPoints', () => {
  it('chooses the nearer cell interior rather than the first overlapping quad', () => {
    expect(assignStickerPoints([quad(0), quad(4)], [red(8)]).map(x => x.color)).toEqual([null, 'R']);
    expect(assignStickerPoints([quad(4), quad(0)], [red(8)]).map(x => x.color)).toEqual(['R', null]);
  });
  it('abstains when overlaps are ambiguous instead of duplicating a detection', () => {
    expect(assignStickerPoints([quad(0), quad(4)], [red(7)]).map(x => x.color)).toEqual([null, null]);
  });
  it('keeps clear non-overlapping detections and does not assign outside points', () => {
    expect(assignStickerPoints([quad(0), quad(15)], [red(5), red(29)]).map(x => x.color)).toEqual(['R', null]);
  });
  it('does not trust competing colors with nearly equal scores', () => {
    expect(assignStickerPoints([quad(0)], [red(5), { ...red(5), color: 'O', confidence: 0.89 }])[0]?.color).toBeNull();
  });
  it('does not assign to an absent or degenerate quad', () => {
    expect(assignStickerPoints([null, [[1, 1], [1, 1], [1, 1], [1, 1]]], [red(5)]).every(x => x.color === null)).toBe(true);
  });
});
