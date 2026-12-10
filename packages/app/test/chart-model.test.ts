import { describe, expect, it } from 'vitest';
import { MAX_BINS, histogramLabels, chooseBucket, dotRadius, downsample, windowStart, yRange } from '../src/components/chart-model.js';

describe('chart model', () => {
  it('windows from the end, 0 = all', () => {
    expect(windowStart(500, 300)).toBe(200);
    expect(windowStart(40, 300)).toBe(0);
    expect(windowStart(500, 0)).toBe(0);
  });
  it('keeps small series whole and down-samples big ones with first/last/best/worst', () => {
    expect(downsample([1, 2, 3], 10)).toEqual([0, 1, 2]);
    const v = Array.from({ length: 10_000 }, (_, i) => 10_000 + (i % 7));
    v[4321] = 5000;
    v[7777] = 99_000;
    const idx = downsample(v);
    expect(idx.length).toBeLessThan(2200);
    expect(idx[0]).toBe(0);
    expect(idx.at(-1)).toBe(9999);
    expect(idx).toContain(4321);
    expect(idx).toContain(7777);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });
  it('chooses buckets', () => {
    expect(chooseBucket('auto', 8000, 12_000)).toBe(500);
    expect(chooseBucket('auto', 8000, 18_000)).toBe(1000);
    expect(chooseBucket('auto', 8000, 40_000)).toBe(5000);
    expect(chooseBucket('1000', 8000, 12_000)).toBe(1000);
    const wide = chooseBucket('250', 0, 100_000);
    expect(100_000 / wide).toBeLessThanOrEqual(MAX_BINS);
  });
  it('maps dot sizes', () => {
    expect([dotRadius('small'), dotRadius('medium'), dotRadius('large')]).toEqual([2, 3, 4.5]);
  });
  it('y range follows drawn series and is never empty', () => {
    const singles = [10_000, 11_000, 12_000, 30_000];
    const avg = [20_000, 21_000, 22_000];
    expect(yRange(singles, [avg], true)!.yMax).toBeGreaterThan(29_000);
    expect(yRange(singles, [avg], false)!.yMax).toBeLessThan(25_000);
    expect(yRange(singles, [], false)).not.toBeNull();
    expect(yRange(singles, [[NaN]], false)!.yMax).toBeGreaterThan(29_000);
    expect(yRange([NaN], [], true)).toBeNull();
  });
});

describe('histogramLabels', () => {
  it('puts labels on round bin edges', () => {
    // 0.25s buckets from 3.0s, 24 bars of 20px: labels at least 44px apart.
    const { values, decimals } = histogramLabels(3000, 250, 24, 20);
    expect(values.slice(0, 3)).toEqual([3000, 4000, 5000]);
    expect(decimals).toBe(0);
    for (const v of values) expect(v % 500).toBe(0);
  });
  it('uses whole seconds for wide buckets', () => {
    const { values, decimals } = histogramLabels(5000, 1000, 10, 50);
    expect(values[0]).toBe(5000);
    expect(decimals).toBe(0);
  });
  it('never repeats or leaves the range', () => {
    const { values } = histogramLabels(3250, 250, 20, 10);
    expect(values.every((v) => v >= 3250 && v <= 8250)).toBe(true);
    expect(new Set(values).size).toBe(values.length);
  });
});
