import { describe, expect, it } from 'vitest';
import type { Solve } from '@cube/timer';
import { centreSquare, validAvatar } from '../src/insights/avatar.js';
import { PERIOD_MS, summariseEvents } from '../src/insights/eventSummaries.js';

const day = 24 * 3600 * 1000;
const now = 1_800_000_000_000;
const solve = (i: number, timeMs: number, finishedAt: number, penalty: Solve['penalty'] = 'OK'): Solve =>
  ({ id: `s${i}`, timeMs, penalty, scramble: '', finishedAt }) as Solve;

describe('summariseEvents', () => {
  it('gives ao12, best, count and the ao12 change over the period, most recent event first', () => {
    const old = Array.from({ length: 12 }, (_, i) => solve(i, 20_000, now - PERIOD_MS - (12 - i) * day));
    const recent = Array.from({ length: 12 }, (_, i) => solve(100 + i, 15_000, now - (12 - i) * day));
    const two = [solve(200, 5000, now - 400 * day), solve(201, 4000, now - 399 * day, 'DNF')];
    const [a, b] = summariseEvents(
      [
        { event: '222', solves: two },
        { event: '333', solves: [...recent, ...old] },
      ],
      now,
    );
    expect(a).toMatchObject({ event: '333', count: 24, best: 15_000, ao12: 15_000, change: -5000 });
    expect(b).toMatchObject({ event: '222', count: 2, best: 5000, change: null });
    expect(b!.ao12).toBeNaN();
  });

  it('leaves out events with no solves', () => {
    expect(summariseEvents([{ event: '444', solves: [] }], now)).toEqual([]);
  });
});

describe('avatar', () => {
  it('crops the centre square', () => {
    expect(centreSquare(400, 300)).toEqual({ sx: 50, sy: 0, side: 300 });
    expect(centreSquare(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 });
  });

  it('accepts only small image data URLs', () => {
    expect(validAvatar('data:image/webp;base64,AAAA')).toBe('data:image/webp;base64,AAAA');
    for (const bad of ['data:image/svg+xml;base64,AAAA', 'https://e.com/a.png', 'data:image/png;base64,AA"A', `data:image/png;base64,${'A'.repeat(400_000)}`, 3])
      expect(validAvatar(bad)).toBeUndefined();
  });
});
