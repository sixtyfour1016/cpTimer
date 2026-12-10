import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fetchCatalogue, fetchPackage, parseCatalogue } from '../src/theme/marketplace.js';
import {
  appearanceWithout,
  installTheme,
  normaliseInstalled,
  parseThemePackage,
  removeTheme,
  toThemePackage,
} from '../src/theme/themePackage.js';
import { DEFAULT_APPEARANCE, readableOn, themeById, withTheme } from '../src/theme/themes.js';

const dir = join(__dirname, '..', 'public', 'themes');
const read = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), 'utf8'));
const classic = () => read('cstimer-classic.json') as Record<string, any>;

describe('parseThemePackage', () => {
  it('reads the staged Aurora Dawn package under its compatibility id', () => {
    const p = parseThemePackage(classic());
    expect(p.name).toBe('Aurora Dawn');
    expect(p.theme).toMatchObject({ dark: false, style: 'soft', gradient: false });
    expect(p.theme.colors).toMatchObject({ bg: '#eaf4f5', panel: '#ffffff', accent: '#126b77', link: '#0f5d6b' });
  });

  it('refuses anything that could reach CSS as more than a colour', () => {
    for (const bad of ['red; background: url(x)', '#fff}', 'var(--x)', 'url(javascript:1)', 'rgb(1,2,3);x', 12]) {
      const p = classic();
      p.theme.colors.bg = bad;
      expect(() => parseThemePackage(p), String(bad)).toThrow(/bg/);
    }
  });

  it('refuses bad ids, missing colours and other formats; drops unknown fonts and styles', () => {
    expect(() => parseThemePackage({ ...classic(), id: '../x' })).toThrow(/id/);
    const missing = classic();
    delete missing.theme.colors.accent;
    expect(() => parseThemePackage(missing)).toThrow(/accent/);
    expect(() => parseThemePackage({ ...classic(), version: 1 })).toThrow(/not a theme package/);
    const odd = classic();
    odd.theme.fonts.ui = 'Comic Sans';
    odd.theme.style = 'neon';
    const p = parseThemePackage(odd);
    expect(p.theme.fonts).toBeUndefined();
    expect(p.theme.style).toBeUndefined();
  });
});

describe('installing and removing', () => {
  const pkg = parseThemePackage(classic());

  it('installs under a pkg: id, and a second install updates in place', () => {
    const once = installTheme([], pkg);
    expect(once.map((t) => t.id)).toEqual(['pkg:cstimer-classic']);
    const twice = installTheme(once, { ...pkg, name: 'Renamed' });
    expect(twice).toHaveLength(1);
    expect(twice[0]!.name).toBe('Renamed');
  });

  it('finds installed themes by id, and falls back once removed', () => {
    const list = installTheme([], pkg);
    expect(themeById('pkg:cstimer-classic', list).name).toBe('Aurora Dawn');
    expect(themeById('pkg:cstimer-classic', removeTheme(list, 'pkg:cstimer-classic')).id).toBe('midnight');
  });

  it('applies the theme’s fonts and gradient, and removing the theme in use goes back to the default', () => {
    const list = installTheme([], pkg);
    const a = withTheme({ ...DEFAULT_APPEARANCE, accent: '#123456' }, list[0]!);
    expect(a).toMatchObject({ themeId: 'pkg:cstimer-classic', uiFont: 'inter', gradient: false, accent: null });
    expect(appearanceWithout({ ...a, timerScale: 1.2 }, 'pkg:cstimer-classic', DEFAULT_APPEARANCE)).toMatchObject({
      themeId: 'midnight',
      accent: null,
      uiFont: DEFAULT_APPEARANCE.uiFont,
      gradient: true,
      timerScale: 1.2,
    });
    expect(appearanceWithout(a, 'pkg:other', DEFAULT_APPEARANCE)).toBe(a);
  });

  it('re-checks stored themes, dropping damaged and duplicate entries', () => {
    const list = installTheme([], pkg);
    const stored = [...list, { ...list[0] }, { ...list[0], packageId: 'broken', colors: { bg: 'red;' } }, 'junk'];
    expect(normaliseInstalled(stored).map((t) => t.id)).toEqual(['pkg:cstimer-classic']);
    expect(normaliseInstalled(undefined)).toEqual([]);
  });

  it('exports the theme in use, with the user accent, as a package that installs again', () => {
    const theme = themeById('ember');
    const out = toThemePackage(theme, { ...withTheme(DEFAULT_APPEARANCE, theme), accent: '#00aa55' }, 'mine', 'Mine');
    const back = parseThemePackage(JSON.parse(JSON.stringify(out)));
    expect(back.theme.colors.accent).toBe('#00aa55');
    expect(back.theme.colors.bg).toBe(theme.colors.bg);
  });
});

describe('the shipped catalogue', () => {
  const entries = parseCatalogue(read('index.json'));

  it('lists seven staged, high-contrast palettes while retaining legacy package ids', () => {
    expect(entries.map((e) => e.id)).toEqual([
      'cstimer-classic',
      'cstimer-yellow',
      'cstimer-maroon',
      'cstimer-black',
      'cstimer-white',
      'solarized-dark',
      'solarized-light',
    ]);
    for (const e of entries) expect(parseThemePackage(read(e.file)).id).toBe(e.id);
  });

  // WCAG relative luminance contrast, for #rrggbb colours.
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c: number) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number];
    return (x + 0.05) / (y + 0.05);
  };

  it('every theme reads: text on page and panels, muted, pickers, links and selected fills at 4.5:1, bold PB cells at 3:1', () => {
    for (const e of entries) {
      const c = parseThemePackage(read(e.file)).theme.colors;
      expect(contrast(c.text, c.bg), `${e.id} text on page`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.text, c.panel), `${e.id} text`).toBeGreaterThanOrEqual(4.45);
      expect(contrast(c.muted, c.panel), `${e.id} muted`).toBeGreaterThanOrEqual(4.45);
      expect(contrast(c.text, c.control!), `${e.id} control`).toBeGreaterThanOrEqual(4.45);
      expect(contrast(c.link!, c.bg), `${e.id} link on page`).toBeGreaterThanOrEqual(4.45);
      expect(contrast(c.link!, c.panel), `${e.id} link on panel`).toBeGreaterThanOrEqual(4.45);
      expect(contrast(c.onAccent, c.accent), `${e.id} selected`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.pb!, c.panel), `${e.id} pb`).toBeGreaterThanOrEqual(3);
      expect(c.onAccent).toBe(readableOn(c.accent));
    }
  });

  it('Aurora Dawn uses the staging palette rather than the previously attributed upstream colours', () => {
    const c = parseThemePackage(read('cstimer-classic.json')).theme.colors;
    expect(c).toMatchObject({
      bg: '#eaf4f5',
      panel: '#ffffff',
      text: '#102a30',
      accent: '#126b77',
      link: '#0f5d6b',
      logo: '#126b77',
      logoBack: '#ffffff',
      shadowColor: '#789198',
      border: '#bfd4d8',
      control: '#e3eff1',
    });
  });

  it('rejects entries whose file would leave the catalogue folder', () => {
    const base = { id: 'x', name: 'x', preview: { bg: '#000', panel: '#000', text: '#fff', accent: '#fff' } };
    expect(parseCatalogue({ themes: [{ ...base, file: '../x.json' }, { ...base, file: 'https://e.com/x.json' }] })).toEqual([]);
  });

  it('downloads through a fetch that serves the folder, and refuses a package that is not the one listed', async () => {
    const serve = async (url: string) => ({ ok: true, status: 200, json: async () => read(url.replace('/themes/', '')) });
    const list = await fetchCatalogue(serve);
    expect((await fetchPackage(list[0]!, serve)).name).toBe('Aurora Dawn');
    await expect(fetchPackage({ ...list[0]!, id: 'other' }, serve)).rejects.toThrow(/not the one listed/);
  });
});
