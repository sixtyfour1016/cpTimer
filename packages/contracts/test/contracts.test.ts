import { describe, expect, it } from 'vitest';
import { FACES, SOLVED_FACELETS, WCA_SCHEME } from '@cube/contracts';

describe('contracts', () => {
  it('solved facelet string has 9 of each face in URFDLB order', () => {
    expect(SOLVED_FACELETS).toHaveLength(54);
    FACES.forEach((f, i) => expect(SOLVED_FACELETS.slice(i * 9, i * 9 + 9)).toBe(f.repeat(9)));
  });
  it('WCA scheme uses six distinct colours', () => {
    expect(new Set(Object.values(WCA_SCHEME)).size).toBe(6);
  });
});
