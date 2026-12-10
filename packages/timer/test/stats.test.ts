import { describe, expect, it } from 'vitest';
import {
  average,
  bestAverage,
  currentAverage,
  ao,
  mean,
  median,
  possibleAverages,
  rollingAverages,
  timeToBeat,
  summarize,
  trimFor,
  type Penalty,
  type Result,
} from '../src/index.js';

const ok = (s: number): Result => ({ timeMs: Math.round(s * 1000), penalty: 'OK' });
const pen = (s: number, penalty: Penalty): Result => ({ timeMs: Math.round(s * 1000), penalty });
const dnf = pen(10, 'DNF');

/** Seeded generator so the brute-force comparison is reproducible. */
function lcg(seed: number) {
  return () => (seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31) / 2 ** 31;
}

describe('averages', () => {
  it('trims 5 % rounded up', () => {
    expect([3, 5, 12, 50, 100, 1000].map(trimFor)).toEqual([1, 1, 1, 3, 5, 50]);
  });

  it('computes a WCA ao5 by dropping best and worst', () => {
    expect(average([ok(10), ok(12), ok(11), ok(9), ok(15)])).toBe(11_000);
  });

  it('counts +2 in the effective time', () => {
    expect(average([ok(10), pen(10, '+2'), ok(11), ok(9), ok(15)])).toBe(11_000);
  });

  it('drops one DNF but not two', () => {
    expect(average([ok(10), dnf, ok(11), ok(9), ok(12)])).toBe(11_000);
    expect(average([ok(10), dnf, ok(11), dnf, ok(12)])).toBe(Infinity);
  });

  it('makes a mean of 3 a DNF if any result is', () => {
    expect(mean([ok(10), ok(11), ok(12)])).toBe(11_000);
    expect(mean([ok(10), dnf, ok(12)])).toBe(Infinity);
  });

  it('returns NaN with too few results', () => {
    expect(currentAverage([ok(1), ok(2), ok(3), ok(4)], 5)).toBeNaN();
    expect(mean([])).toBeNaN();
  });

  it('rolling averages match recomputing every window', () => {
    const rand = lcg(7);
    const results = Array.from({ length: 300 }, () =>
      rand() < 0.05 ? dnf : rand() < 0.05 ? pen(8 + rand() * 6, '+2') : ok(8 + rand() * 6),
    );
    for (const n of [5, 12, 50]) {
      const rolling = rollingAverages(results, n);
      rolling.forEach((v, i) => {
        if (i < n - 1) expect(v).toBeNaN();
        else expect(v).toBeCloseTo(average(results.slice(i - n + 1, i + 1)), 9);
      });
    }
  });

  it('finds the best average and where it ends', () => {
    const results = [ok(20), ok(20), ok(20), ok(10), ok(10), ok(10), ok(20)];
    expect(bestAverage(results, 3, 0)).toEqual({ ms: 10_000, endIndex: 5 });
    expect(bestAverage(results.slice(0, 2), 3, 0)).toBeNull();
  });

  it('rejects windows that trim everything', () => {
    expect(() => rollingAverages([], 2, 1)).toThrow(RangeError);
  });
});

describe('summarize', () => {
  it('summarises a session, excluding DNFs from mean and spread', () => {
    const s = summarize([ok(10), dnf, ok(12), pen(9, '+2'), ok(14)], [ao(5)]);
    expect(s).toMatchObject({ count: 5, solved: 4, best: 10_000, worst: 14_000 });
    // Effective non-DNF times: 10, 12, 11 (9 + 2), 14.
    expect(s.mean).toBeCloseTo(11_750);
    expect(s.stdDev).toBeCloseTo(Math.sqrt(2.1875) * 1000);
    // ao5 drops 10 and the DNF: (11 + 12 + 14) / 3.
    expect(s.averages[0]?.current).toBeCloseTo(37_000 / 3);
    expect(s.averages[0]?.best).toBe(s.averages[0]?.current);
    expect(s.averages[0]?.bestEndIndex).toBe(4);
    expect(s.median).toBe(12_000);
  });

  it('handles empty and all-DNF sessions', () => {
    expect(summarize([]).best).toBeNaN();
    expect(summarize([dnf, dnf]).best).toBe(Infinity);
  });
});

describe('median', () => {
  it('handles odd, even and DNF-heavy lists', () => {
    expect(median([ok(3), ok(1), ok(2)])).toBe(2000);
    expect(median([ok(4), ok(1), ok(2), ok(3)])).toBe(2500);
    expect(median([ok(1), dnf])).toBe(Infinity);
    expect(median([])).toBeNaN();
  });
});

describe('possible averages', () => {
  it('gives BPA and WPA with one solve left in an ao5', () => {
    // 10, 11, 12, 13: BPA drops the instant solve and 13 -> (10+11+12)/3; WPA drops 10 and the DNF.
    expect(possibleAverages([ok(10), ok(11), ok(12), ok(13)], 5)).toEqual({ best: 11_000, worst: 12_000 });
    expect(possibleAverages([ok(10)], 5)).toBeNull();
  });
});

describe('time to beat', () => {
  it('finds the slowest single that still sets a best average', () => {
    const results = [ok(12), ok(11), ok(13), ok(12), ok(14), ok(9), ok(10), ok(11), ok(12)];
    const best = bestAverage(results, 5)!.ms;
    const t = timeToBeat(results, 5)!;
    expect(t).toBeGreaterThan(0);
    expect(average([...results.slice(-4), ok(t / 1000)])).toBeLessThan(best);
    expect(average([...results.slice(-4), ok((t + 1) / 1000)])).toBeGreaterThanOrEqual(best);
  });

  it('is null when no single can beat the best', () => {
    expect(timeToBeat([ok(5), ok(5), ok(5), ok(5), ok(5), ok(20), ok(20), ok(20), ok(20)], 5)).toBeNull();
    expect(timeToBeat([ok(5), ok(5)], 5)).toBeNull();
  });
});
