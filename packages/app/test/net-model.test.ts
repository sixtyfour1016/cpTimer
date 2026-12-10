import { describe, expect, it } from 'vitest';
import { SOLVED_FACELETS, netFacelets, netStickers } from '../src/components/net-model.js';

describe('net model', () => {
  it('solved state has one colour per face', () => {
    const f = netFacelets(null);
    expect(f).toBe(SOLVED_FACELETS);
    expect(netFacelets('')).toBe(SOLVED_FACELETS);
  });

  it('a move changes the right stickers', () => {
    const f = netFacelets('U');
    expect(f.slice(0, 9)).toBe('UUUUUUUUU');
    expect(f.slice(27, 36)).toBe(SOLVED_FACELETS.slice(27, 36));
    // U turn: the top rows of R, F, L, B are replaced, D is untouched
    expect(f.slice(9, 12)).toBe('BBB');
    expect(f.slice(18, 21)).toBe('RRR');
    expect(f.slice(36, 39)).toBe('FFF');
    expect(f.slice(45, 48)).toBe('LLL');
    expect(f.slice(12, 18)).toBe('RRRRRR');
  });

  it('invalid scramble falls back without throwing', () => {
    expect(() => netFacelets('R Q9 ???')).not.toThrow();
    const prev = netFacelets("R U R'");
    expect(netFacelets('not a scramble', prev)).toBe(prev);
    expect(netFacelets('not a scramble')).toBe(SOLVED_FACELETS);
  });

  it('lays out 54 distinct cells in the cross', () => {
    const s = netStickers();
    expect(s).toHaveLength(54);
    expect(new Set(s.map((t) => `${t.x},${t.y}`)).size).toBe(54);
    const at = (face: string, i: number) => s.find((t) => t.face === face && t.index % 9 === i)!;
    expect(at('U', 0)).toMatchObject({ x: 3, y: 0 });
    expect(at('F', 0)).toMatchObject({ x: 3, y: 3 });
    expect(at('L', 0).x).toBeLessThan(at('F', 0).x);
    expect(at('R', 0).x).toBeGreaterThan(at('F', 0).x);
    expect(at('D', 0).y).toBeGreaterThan(at('F', 0).y);
  });
});
