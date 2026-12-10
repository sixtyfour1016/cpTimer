import { describe, expect, it } from 'vitest';
import { runningText } from '../src/components/TimerDisplay.js';

describe('runningText', () => {
  it("shows csTimer's 0.1 s updates, never a tenth that has not passed", () => {
    expect(runningText(12_399, 'tenths', 2)).toBe('12.3');
    expect(runningText(12_400, 'tenths', 2)).toBe('12.4');
    expect(runningText(61_050, 'tenths', 2)).toBe('1:01.0');
  });

  it('keeps the other modes', () => {
    expect(runningText(12_345, 'full', 2)).toBe('12.34');
    expect(runningText(12_345, 'seconds', 2)).toBe('12');
    expect(runningText(12_345, 'label', 2)).toBe('solve');
  });
});
