import { describe, expect, it } from 'vitest';
import { THEMES, themeById } from '../src/theme/themes.js';

describe('MVP theme palette', () => {
  it('ships five curated built-in themes', () => {
    expect(THEMES.map(({ id }) => id)).toEqual(['midnight', 'aurora', 'ember', 'paper', 'terminal']);
  });

  it('safely falls back to Midnight when saved settings reference a removed theme', () => {
    expect(themeById('sakura').id).toBe('midnight');
    expect(themeById('glass').id).toBe('midnight');
    expect(themeById('mint').id).toBe('midnight');
  });
});
