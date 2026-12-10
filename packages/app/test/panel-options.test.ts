import { describe, expect, it } from 'vitest';
import {
  CONFIGURABLE,
  DEFAULT_PANEL_OPTIONS,
  PANEL_FIELDS,
  optionsFor,
  resetOptions,
  withOptions,
  withPreviewFallback, withLegacyFallbacks } from '../src/layout/panel-options.js';

describe('panel options', () => {
  it('gives defaults for missing or garbage storage', () => {
    for (const id of CONFIGURABLE) {
      expect(optionsFor(id, undefined)).toEqual(DEFAULT_PANEL_OPTIONS[id]);
      expect(optionsFor(id, { [id]: 'junk' })).toEqual(DEFAULT_PANEL_OPTIONS[id]);
      expect(optionsFor(id, { [id]: { bogus: 1 } })).toEqual(DEFAULT_PANEL_OPTIONS[id]);
    }
  });

  it('keeps valid values and replaces invalid ones one by one', () => {
    const t = optionsFor('trend', { trend: { window: 100, ao12: false, dotSize: 'huge', singles: 'yes' } });
    expect(t).toMatchObject({ window: 100, ao12: false, dotSize: 'medium', singles: true });
  });

  it('keeps list order, drops unknown and repeated entries, and allows an empty list', () => {
    expect(optionsFor('stats', { stats: { rows: ['ao100', 'nope', 'ao5', 'ao100'] } }).rows).toEqual(['ao100', 'ao5']);
    expect(optionsFor('stats', { stats: { rows: ['single', 'ao5'] } }).rows).toEqual(['single', 'ao5']);
    expect(optionsFor('stats', { stats: { cards: [] } }).cards).toEqual([]);
  });

  it('withOptions and resetOptions change only one panel', () => {
    const a = withOptions({ times: { density: 'compact' } }, 'trend', { ...DEFAULT_PANEL_OPTIONS.trend, ao100: true });
    expect(optionsFor('trend', a).ao100).toBe(true);
    expect(optionsFor('times', a).density).toBe('compact');
    expect(resetOptions(a, 'trend')).toEqual({ times: { density: 'compact' } });
  });

  it('ignores a stale pageSize in stored times options', () => {
    const t = optionsFor('times', { times: { pageSize: 25, showAo5: false } });
    // The old showAo5 switch, off, becomes an empty first column.
    expect(t).toEqual({ ...DEFAULT_PANEL_OPTIONS.times, column1: 'none' });
    expect(optionsFor('times', { times: { column2: 'mo3', showAo12: false } }).column2).toBe('mo3');
    expect('pageSize' in t).toBe(false);
  });

  it('every field names a real option and every choice survives normalising', () => {
    for (const id of CONFIGURABLE) {
      const defaults = DEFAULT_PANEL_OPTIONS[id] as unknown as Record<string, unknown>;
      for (const f of PANEL_FIELDS[id]) {
        expect(Object.keys(defaults)).toContain(f.key);
        if (f.kind === 'choice') {
          for (const c of f.choices) {
            const out = optionsFor(id, { [id]: { [f.key]: c.value } }) as unknown as Record<string, unknown>;
            expect(out[f.key]).toBe(c.value);
          }
        }
      }
    }
  });
});

describe('preview panel options', () => {
  it('defaults to 2D (as csTimer does), accepts 3D, rejects junk', () => {
    expect(optionsFor('preview', undefined)).toEqual({ mode: '2D', follow: true });
    expect(optionsFor('preview', { preview: { mode: '3D' } }).mode).toBe('3D');
    expect(optionsFor('preview', { preview: { mode: 'flat' } }).mode).toBe('2D');
  });

  it('falls back to the global setting only when the panel has no valid mode', () => {
    expect(optionsFor('preview', withPreviewFallback(undefined, '2D')).mode).toBe('2D');
    expect(optionsFor('preview', withPreviewFallback({ preview: { mode: 'x' } }, '2D')).mode).toBe('2D');
    expect(optionsFor('preview', withPreviewFallback({ preview: { mode: '3D' } }, '2D')).mode).toBe('3D');
    const other = { times: { density: 'compact' } };
    expect(withPreviewFallback(other, '3D')).toMatchObject(other);
  });
});

describe('timer panel options', () => {
  it("defaults to csTimer's: 0.1 s updates, small decimals, average and red/green difference labels", () => {
    expect(optionsFor('timer', undefined)).toEqual({
      running: 'tenths',
      font: 'theme',
      size: 1,
      smallDecimals: true,
      showAverages: true,
      showDiff: 'redgreen',
      showHint: true,
    });
  });

  it('drops junk and keeps valid choices', () => {
    const t = optionsFor('timer', { timer: { running: 'fast', font: 'Comic Sans', size: 7, showDiff: 'gr', smallDecimals: false } });
    expect(t).toMatchObject({ running: 'tenths', font: 'theme', size: 1, showDiff: 'redgreen', smallDecimals: false });
  });

  it("falls back to the older global running display until the panel has its own", () => {
    const legacy = { preview: '2D' as const, runningDisplay: 'hidden' as const };
    expect(optionsFor('timer', withLegacyFallbacks(undefined, legacy)).running).toBe('hidden');
    expect(optionsFor('timer', withLegacyFallbacks({ timer: { running: 'full' } }, legacy)).running).toBe('full');
    expect(optionsFor('preview', withLegacyFallbacks(undefined, legacy)).mode).toBe('2D');
  });
});
