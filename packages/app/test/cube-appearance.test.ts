import { describe, expect, it } from 'vitest';
import { CUBE_FACES, DEFAULT_APPEARANCE_CUBE, PRESETS, cubeCssVars, normaliseCube, withColour, withPreset } from '../src/cube/appearance.js';

describe('cube appearance', () => {
  it('defaults for missing or garbage storage', () => {
    expect(normaliseCube(undefined)).toEqual(DEFAULT_APPEARANCE_CUBE);
    expect(normaliseCube('x')).toEqual(DEFAULT_APPEARANCE_CUBE);
    expect(normaliseCube({ palette: { U: 'red', R: 12 }, model: 'x', body: '#zzz' })).toEqual(DEFAULT_APPEARANCE_CUBE);
  });
  it('keeps valid colours and fixes invalid ones one by one', () => {
    const a = normaliseCube({ palette: { U: '#FF00FF', R: 'nope' }, model: 'classic' });
    expect(a.palette.U).toBe('#ff00ff');
    expect(a.palette.R).toBe(DEFAULT_APPEARANCE_CUBE.palette.R);
    expect(a.model).toBe('classic');
    expect(a.preset).toBe('custom');
  });
  it('every preset is valid, distinct and names itself after normalising', () => {
    const seen = new Set<string>();
    for (const p of PRESETS) {
      expect(new Set(CUBE_FACES.map((f) => p.palette[f])).size).toBe(6);
      expect(normaliseCube({ palette: p.palette }).preset).toBe(p.id);
      seen.add(JSON.stringify(p.palette));
    }
    expect(seen.size).toBe(PRESETS.length);
  });
  it('withPreset replaces the palette only; withColour makes it custom, and back', () => {
    const base = { ...DEFAULT_APPEARANCE_CUBE, model: 'classic' as const, body: '#222222' };
    const j = withPreset(base, 'japanese');
    expect(j.preset).toBe('japanese');
    expect(j.model).toBe('classic');
    expect(j.body).toBe('#222222');
    const edited = withColour(j, 'U', '#123456');
    expect(edited.preset).toBe('custom');
    expect(withColour(edited, 'U', j.palette.U).preset).toBe('japanese');
    expect(withPreset(base, 'nope')).toBe(base);
  });
  it('css vars cover all faces and the body', () => {
    const v = cubeCssVars(DEFAULT_APPEARANCE_CUBE);
    expect(Object.keys(v).sort()).toEqual(['--c3-B', '--c3-D', '--c3-F', '--c3-L', '--c3-R', '--c3-U', '--c3-body']);
  });
});
