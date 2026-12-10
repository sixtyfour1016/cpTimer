import { describe, expect, it } from 'vitest';
import { WINDOW_STEP, growWindow, visibleIndices } from '../src/components/times-model.js';

describe('times-model', () => {
  it('newest first shows the tail, newest at the top', () => {
    expect(visibleIndices(10, 3, true)).toEqual({ indices: [9, 8, 7], remaining: 7 });
  });
  it('oldest first shows from solve 1', () => {
    expect(visibleIndices(10, 3, false)).toEqual({ indices: [0, 1, 2], remaining: 7 });
  });
  it('clamps to the total', () => {
    expect(visibleIndices(2, 50, true)).toEqual({ indices: [1, 0], remaining: 0 });
    expect(visibleIndices(0, 50, false)).toEqual({ indices: [], remaining: 0 });
  });
  it('grows the window one step at a time, never past the total', () => {
    expect(WINDOW_STEP).toBe(100);
    expect(growWindow(600, 100)).toBe(200);
    expect(growWindow(250, 200)).toBe(250);
    expect(growWindow(250, 250)).toBe(250);
    expect(growWindow(0, 100)).toBe(0);
    expect(growWindow(600, 100, 50)).toBe(150);
  });
});
