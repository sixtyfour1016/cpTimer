import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/data/settings.js';
import { THEMES, readableOn } from '../src/theme/themes.js';
import { contrastOver, exportInk, minPanelOpacity, resolveVideoTheme } from '../src/share/videoTheme.js';
it('all built-ins pass 4.5 against both extremes at <=90%, with minimal export-only muted repair', () => {
  for (const theme of THEMES) {
    const colors = exportInk(theme.colors);
    const opacity = minPanelOpacity(colors);
    expect(opacity, theme.id).toBeLessThanOrEqual(.9);
    expect(colors.text).toBe(theme.colors.text);
    for (const ink of [colors.text, colors.muted]) for (const back of ['#000000', '#ffffff']) expect(contrastOver(ink, colors.bg, opacity, back), theme.id).toBeGreaterThanOrEqual(4.5 - 1e-6);
    if (colors.muted !== theme.colors.muted) {
      expect(Math.min(...['#000000', '#ffffff'].map(b => contrastOver(theme.colors.muted, colors.bg, .9, b)))).toBeLessThan(4.5);
    }
  }
});
it('snapshots accent, fonts, cube and effective day/night appearance', () => {
  const s = structuredClone(DEFAULT_SETTINGS); s.appearance.accent = '#123456';
  const t = resolveVideoTheme(s, false);
  expect(t.colors.accent).toBe('#123456'); expect(t.colors.onAccent).toBe(readableOn('#123456'));
  s.appearance.accent = '#ffffff'; expect(t.colors.accent).toBe('#123456');
  s.dayNight = { enabled: true, light: 'paper', dark: 'midnight' };
  expect(resolveVideoTheme(s, false).colors.bg).toBe(THEMES.find(t => t.id === 'paper')!.colors.bg);
});
it('refuses a missing bundled font instead of silently using a fallback', async () => {
  const { loadExportFonts } = await import('../src/share/videoTheme.js');
  const original=globalThis.document;
  Object.defineProperty(globalThis,'document',{configurable:true,value:{fonts:{load:async()=>[],check:()=>true}}});
  try { await expect(loadExportFonts(resolveVideoTheme(DEFAULT_SETTINGS,false))).rejects.toThrow(/font/i); }
  finally { Object.defineProperty(globalThis,'document',{configurable:true,value:original}); }
});
