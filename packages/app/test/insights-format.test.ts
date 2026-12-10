import { describe, expect, it } from 'vitest';
import { trendText } from '../src/insights/PhaseCard.js';
import { dateOf, monthOf } from '../src/insights/format.js';

describe('insights formatting', () => {
  it('writes trends as signed seconds with two decimals', () => {
    expect(trendText(null)).toBe('–');
    expect(trendText(2)).toBe('0.00');
    expect(trendText(-12)).toBe('-0.01');
    expect(trendText(30)).toBe('+0.03');
  });
  it('uses fixed three-letter month names', () => {
    const t = new Date(2022, 8, 5).getTime();
    expect(monthOf(t)).toBe('Sep 2022');
    expect(dateOf(t)).toBe('Sep 5, 2022');
    expect(dateOf(t, false)).toBe('Sep 5');
  });
});
