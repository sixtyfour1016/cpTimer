import { describe, expect, it } from 'vitest';
import { clockText } from '../src/components/ClockPanel.js';
import { pathFor, resolve } from '../src/hooks/useViewRoute.js';
import { addSpacer, defaultLayout, isLayoutTree, isSpacer, normalise, panelIds, panelName, removePanel, resizeDivider } from '../src/layout/model.js';
import { optionsFor } from '../src/layout/panel-options.js';

const visible = ['timer', 'scramble', 'stats', 'times', 'preview'] as const;

describe('spacers', () => {
  const base = defaultLayout([...visible])!;

  it('adds numbered spacers beside a panel, or along the bottom', () => {
    const one = addSpacer(base, 'timer');
    const two = addSpacer(one);
    expect(panelIds(two).filter(isSpacer)).toEqual(['spacer-1', 'spacer-2']);
    expect(isLayoutTree(two)).toBe(true);
    expect(panelName('spacer-2')).toBe('Spacer');
  });

  it('survive normalising (they are not in the visible list) and go when removed', () => {
    const tree = addSpacer(base, 'stats');
    const back = normalise(JSON.parse(JSON.stringify(tree)), [...visible])!;
    expect(panelIds(back)).toContain('spacer-1');
    expect(panelIds(removePanel(back, 'spacer-1')!)).not.toContain('spacer-1');
  });

  it('a layout of nothing but spacers falls back to the default', () => {
    const tree = addSpacer(addSpacer(base));
    const onlySpacers = normalise(tree, []);
    expect(onlySpacers).toBeNull();
  });

  it('refuses malformed spacer ids', () => {
    const bad = { kind: 'split', dir: 'row', children: [{ kind: 'panel', id: 'timer' }, { kind: 'panel', id: 'spacer-x' }], sizes: [0.5, 0.5] };
    expect(isLayoutTree(bad)).toBe(false);
  });

  it('can be squeezed small', () => {
    const tree = { kind: 'split', dir: 'row', children: [{ kind: 'panel', id: 'timer' }, { kind: 'panel', id: 'spacer-1' }], sizes: [0.5, 0.5] } as const;
    const moved = resizeDivider(tree as never, [], 0, 0.45);
    expect((moved as { sizes: number[] }).sizes[1]).toBeLessThan(0.1);
  });
});

describe('clock', () => {
  const d = new Date(2026, 11, 8, 14, 5, 9);
  it('formats 24- and 12-hour time, with and without seconds', () => {
    expect(clockText(d, { seconds: true, hours: '24' })).toBe('14:05:09');
    expect(clockText(d, { seconds: false, hours: '12' })).toBe('2:05 PM');
    expect(clockText(new Date(2026, 0, 1, 0, 7), { seconds: false, hours: '12' })).toBe('12:07 AM');
  });

  it('normalises stored options', () => {
    expect(optionsFor('clock', { clock: { style: 'analog', hours: '13', font: 'lcd' } })).toEqual({
      style: 'analog',
      seconds: true,
      hours: '24',
      showDate: false,
      font: 'lcd',
    });
    expect(optionsFor('timer', { timer: { font: 'Comic Sans' } }).font).toBe('theme');
  });
});

describe('page addresses', () => {
  it('ships the timer only and redirects retired feature pages home', () => {
    expect(resolve(pathFor('timer', '/'), '', '/')).toEqual({ view: 'timer', replace: null });
    for (const path of ['/trainer', '/insights/', '/themes']) {
      expect(resolve(path, '', '/')).toEqual({ view: 'timer', replace: '/' });
    }
  });

  it('works under a subfolder', () => {
    expect(pathFor('timer', '/cp/')).toBe('/cp/');
    expect(resolve('/cp/trainer', '', '/cp/')).toEqual({ view: 'timer', replace: '/cp/' });
    expect(resolve('/cp', '', '/cp/')).toEqual({ view: 'timer', replace: null });
  });

  it('sends unknown addresses home (keeping an open solve) and retires the old #themes address', () => {
    expect(resolve('/nope', '#solve/abc', '/')).toEqual({ view: 'timer', replace: '/#solve/abc' });
    expect(resolve('/', '#themes', '/')).toEqual({ view: 'timer', replace: '/' });
    expect(resolve('/', '#solve/abc', '/')).toEqual({ view: 'timer', replace: null });
  });
});
