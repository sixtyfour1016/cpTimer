import { describe, expect, it } from 'vitest';
import { algKey, caseStats, sameAlg, type CaseObservation } from '../src/index.js';

const AA = "R' U R' D2 R U' R' D2 R2";

describe('algKey', () => {
  it('treats the Aa perm with and without its rotations as one algorithm', () => {
    expect(sameAlg(`x ${AA} x'`, AA)).toBe(true);
    expect(algKey(`x ${AA} x'`)).toBe(AA);
  });
  it('ignores which rotation is at the ends (x vs x2, y, z)', () => {
    expect(sameAlg(`x2 ${AA}`, `x ${AA} y'`)).toBe(true);
    expect(sameAlg(`z ${AA} z2`, AA)).toBe(true);
  });
  it('keeps different real moves apart', () => {
    expect(sameAlg(AA, "R' U R' D2 R U' R' D2 R")).toBe(false);
    expect(sameAlg(`x ${AA}`, `x ${AA.replace('R2', "R'")}`)).toBe(false);
  });
  it('does not strip rotations in the middle', () => {
    expect(algKey("R U x R' U'")).toBe("R U x R' U'");
    expect(sameAlg("R U x R' U'", "R U R' U'")).toBe(false);
  });
});

describe('caseStats groups algorithms by algKey', () => {
  it('merges spellings and shows the most common', () => {
    const obs = (alg: string): CaseObservation & { at: number } =>
      ({ caseId: 'pll-Aa', set: 'pll', recognitionMs: 1, executionMs: 1, moveCount: 9, alg, twoLook: false, at: 1 }) as never;
    const st = caseStats([obs(AA), obs(AA), obs(`x ${AA} x'`)] as never).get('pll-Aa')!;
    expect(st.algs).toEqual([{ alg: AA, count: 3 }]);
  });
});
