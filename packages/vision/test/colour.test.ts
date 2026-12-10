import { describe, expect, it } from 'vitest';
import { classify, defaultCalibration, rgbToLab } from '../src/index.js';

describe('colour', () => {
  it('converts sRGB to Lab', () => {
    const white = rgbToLab(255, 255, 255);
    expect(white[0]).toBeCloseTo(100, 0);
    expect(Math.abs(white[1])).toBeLessThan(0.5);
    expect(Math.abs(white[2])).toBeLessThan(0.5);
    expect(rgbToLab(0, 0, 0)[0]).toBeCloseTo(0, 1);
    const red = rgbToLab(255, 0, 0);
    expect(red[0]).toBeCloseTo(53.2, 0);
    expect(red[1]).toBeCloseTo(80.1, 0);
  });

  it('classifies typical sticker colours and rejects skin and plastic', () => {
    const cal = defaultCalibration();
    expect(classify(rgbToLab(230, 228, 225), cal).color).toBe('W');
    expect(classify(rgbToLab(240, 205, 30), cal).color).toBe('Y');
    expect(classify(rgbToLab(30, 140, 60), cal).color).toBe('G');
    expect(classify(rgbToLab(20, 70, 170), cal).color).toBe('B');
    expect(classify(rgbToLab(180, 25, 35), cal).color).toBe('R');
    expect(classify(rgbToLab(240, 120, 30), cal).color).toBe('O');
    expect(classify(rgbToLab(215, 165, 135), cal).color).toBeNull();
    expect(classify(rgbToLab(12, 12, 14), cal).color).toBeNull();
  });
});
