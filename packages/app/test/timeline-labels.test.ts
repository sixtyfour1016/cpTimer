import { describe, expect, it } from 'vitest';
import { fitLabel, shortStepLabel } from '../src/components/timeline-labels.js';

describe('timeline labels', () => {
  it('shortens pair labels', () => {
    expect(shortStepLabel('2nd pair')).toBe('2nd');
    expect(shortStepLabel('2nd + 3rd pair')).toBe('2+3');
    expect(shortStepLabel('OLL')).toBe('OLL');
  });
  it('uses the full label when it fits, short when not, none when too narrow', () => {
    expect(fitLabel('2nd pair', 80)).toBe('2nd pair');
    expect(fitLabel('2nd pair', 32)).toBe('2nd');
    expect(fitLabel('2nd pair', 10)).toBe('');
    expect(fitLabel('OLL', 12)).toBe('');
  });
  it('never returns text wider than the segment', () => {
    for (let w = 0; w < 120; w += 3) {
      for (const l of ['Cross', '1st pair', '2nd + 3rd pair', 'OLL', 'PLL', 'AUF']) {
        const t = fitLabel(l, w);
        expect(t.length * 5.6 + 6 <= w || t === '').toBe(true);
      }
    }
  });
});
