import { describe, expect, it } from 'vitest';
import { statsSpecs } from '../src/layout/stats-specs.js';

describe('statsSpecs', () => {
  it('unions table rows and average cards, in canonical order, without duplicates', () => {
    const specs = statsSpecs({ rows: ['ao100', 'mo3', 'ao12'], cards: ['single', 'ao5', 'ao12'] });
    expect(specs.map((s) => s.label)).toEqual(['mo3', 'ao5', 'ao12', 'ao100']);
    expect(specs.map((s) => s.n)).toEqual([3, 5, 12, 100]);
  });
  it('mo has no trim and ao does', () => {
    const [m, a] = statsSpecs({ rows: ['mo3', 'ao5'], cards: [] });
    expect(m!.trim).toBe(0);
    expect(a!.trim).toBeGreaterThan(0);
  });
  it('is empty when nothing is chosen', () => {
    expect(statsSpecs({ rows: [], cards: ['single'] })).toEqual([]);
  });
});
