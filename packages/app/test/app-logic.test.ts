import { describe, expect, it } from 'vitest';
import type { Result } from '@cube/timer';
import { newPersonalBests } from '../src/pb.js';
import { initialQueue, missing, queueReducer, type QueueAction, type QueueState } from '../src/hooks/scrambleQueue.js';
import { parseThemeFile, toThemeFile } from '../src/theme/themeFile.js';
import { DEFAULT_APPEARANCE, readableOn, themeById, withTheme } from '../src/theme/themes.js';
import { parseBackup, sessionToCsv, toBackup } from '../src/data/backup.js';
import { DEFAULT_SETTINGS, withDefaults } from '../src/data/settings.js';
import { TAIL_MS, markersFor, pickMimeType, recordingAction } from '../src/camera/recording.js';

const ok = (s: number): Result => ({ timeMs: s * 1000, penalty: 'OK' });

describe('personal bests', () => {
  it('fires for a new best single and best ao5, not for the first solve or a DNF', () => {
    expect(newPersonalBests([], ok(10))).toEqual([]);
    expect(newPersonalBests([ok(10)], { timeMs: 1, penalty: 'DNF' })).toEqual([]);
    expect(newPersonalBests([ok(10), ok(11)], ok(9))).toEqual(['single']);
    const four = [ok(12), ok(12), ok(12), ok(12), ok(12), ok(10), ok(10), ok(10)];
    expect(newPersonalBests(four, ok(11))).toEqual(['ao5']);
  });
});

const play = (actions: QueueAction[], s: QueueState = initialQueue) => actions.reduce(queueReducer, s);

describe('scramble queue', () => {
  it('shows the first scramble at once and keeps three ahead', () => {
    const s = play([
      { type: 'reset' },
      { type: 'requested', count: 4 },
      { type: 'generated', epoch: 1, scramble: 'A' },
    ]);
    expect(s.history).toEqual(['A']);
    expect(missing(s)).toBe(0);
    const t = play([{ type: 'generated', epoch: 1, scramble: 'B' }, { type: 'next' }], s);
    expect(t.history).toEqual(['A', 'B']);
    expect(missing(t)).toBe(1);
  });

  it('drops scrambles from an earlier event', () => {
    const s = play([
      { type: 'reset' },
      { type: 'requested', count: 4 },
      { type: 'reset' },
      { type: 'generated', epoch: 1, scramble: 'old' },
    ]);
    expect(s.history).toEqual([]);
    expect(s.pending).toBe(0);
  });

  it('goes back and forward through history, and queues custom scrambles first', () => {
    let s = play([
      { type: 'reset' },
      { type: 'generated', epoch: 1, scramble: 'A' },
      { type: 'generated', epoch: 1, scramble: 'B' },
    ]);
    s = play([{ type: 'next' }, { type: 'previous' }], s);
    expect(s.history[s.index]).toBe('A');
    s = play([{ type: 'custom', scrambles: ['X', 'Y'] }], s);
    expect(s.history[s.index]).toBe('X');
    // B was already shown, so it leaves the forward history rather than being re-queued.
    expect(s.upcoming).toEqual(['Y']);
  });

  it('stops retrying after repeated failures', () => {
    const s = play([
      { type: 'reset' },
      { type: 'requested', count: 3 },
      ...[1, 2, 3].map(() => ({ type: 'failed', epoch: 1 }) as const),
    ]);
    expect(missing(s)).toBe(0);
  });
});

describe('theme files', () => {
  it('round-trips and sanitises hostile values', () => {
    const file = toThemeFile('Mine', { ...DEFAULT_APPEARANCE, accent: '#ff00aa' });
    expect(parseThemeFile(JSON.stringify(file))).toEqual(file);
    const hostile = {
      ...file,
      appearance: { ...file.appearance, accent: 'red;}body{display:none', timerScale: 99, uiFont: 'x' },
    };
    const parsed = parseThemeFile(JSON.stringify(hostile)).appearance;
    expect(parsed.accent).toBeNull();
    expect(parsed.timerScale).toBe(1.4);
    expect(parsed.uiFont).toBe(DEFAULT_APPEARANCE.uiFont);
    expect(() => parseThemeFile('{"format":"other"}')).toThrow();
  });

  it('picks readable text for an accent', () => {
    expect(readableOn('#ffffff')).not.toBe('#ffffff');
    expect(readableOn('#000000')).toBe('#ffffff');
  });
});

describe('surface styles', () => {
  it('picking a theme takes its fonts and clears accent and style overrides', () => {
    const custom = { ...DEFAULT_APPEARANCE, accent: '#ff0000', style: 'glass' as const };
    const next = withTheme(custom, themeById('terminal'));
    expect(next).toMatchObject({ themeId: 'terminal', accent: null, style: null, uiFont: 'jetbrains-mono' });
    expect(withTheme(custom, themeById('midnight')).uiFont).toBe(custom.uiFont);
  });

  it('theme files keep a known style and drop anything else', () => {
    const file = (style: unknown) =>
      JSON.stringify(toThemeFile('t', { ...DEFAULT_APPEARANCE, style: style as 'glass' }));
    expect(parseThemeFile(file('terminal')).appearance.style).toBe('terminal');
    expect(parseThemeFile(file('url(evil)')).appearance.style).toBeNull();
  });
});

describe('backups and settings', () => {
  const session = {
    id: 's',
    name: 'Main',
    event: '333',
    createdAt: 0,
    solves: [
      { id: 'a', timeMs: 12_345, penalty: '+2' as const, scramble: "R U, R'", finishedAt: 0, comment: 'said "nice"' },
    ],
  };

  it('round-trips a backup and rejects other files', () => {
    const b = toBackup([session], DEFAULT_SETTINGS, 1);
    expect(parseBackup(JSON.stringify(b))).toEqual(b);
    expect(() => parseBackup('{}')).toThrow(/not a cube-timer backup/);
    expect(() => parseBackup(JSON.stringify({ ...b, version: 99 }))).toThrow(/newer/);
  });

  it('writes CSV with quoting', () => {
    expect(sessionToCsv(session).split('\n')[1]).toBe(
      '1,12.345,+2,14.345,"R U, R\'",1970-01-01T00:00:00.000Z,"said ""nice"""',
    );
  });

  it('fills settings added after they were saved', () => {
    const s = withDefaults({ holdMs: 0, features: { chart: false, preview: true } as never });
    expect(s.holdMs).toBe(0);
    expect(s.features).toEqual({ camera: false });
    expect(s.appearance).toEqual(DEFAULT_APPEARANCE);
  });
});

describe('camera recording', () => {
  it('starts at inspection, or at the hold when inspection is off', () => {
    expect(recordingAction('idle', 'inspecting', false)).toBe('start');
    expect(recordingAction('idle', 'holding', false)).toBe('start');
    expect(recordingAction('inspecting', 'holding', true)).toBeNull();
    expect(recordingAction('holding', 'running', true)).toBeNull();
  });

  it('throws away an attempt that ends without a solve, keeps one that finished', () => {
    expect(recordingAction('inspecting', 'idle', true)).toBe('discard');
    expect(recordingAction('holding', 'idle', true)).toBe('discard');
    expect(recordingAction('running', 'idle', true)).toBeNull();
    expect(recordingAction('running', 'idle', false)).toBeNull();
  });

  it('places the timer events on the video clock', () => {
    const finished = { result: ok(9), startMs: 21_000, stopMs: 30_000, inspectionMs: 8000 };
    expect(markersFor(12_500, finished)).toEqual({
      inspectionStartMs: 500,
      startMs: 8500,
      stopMs: 17_500,
      durationMs: 17_500 + TAIL_MS,
    });
    expect(markersFor(20_000, { ...finished, inspectionMs: null }).inspectionStartMs).toBeNull();
  });

  it('records the best supported format', () => {
    expect(pickMimeType((t) => t === 'video/webm' || t === 'video/mp4')).toBe('video/webm');
    expect(pickMimeType((t) => t.startsWith('video/mp4'))).toBe('video/mp4;codecs=avc1');
    expect(pickMimeType(() => false)).toBe('');
  });

  it('prefers recording formats that explicitly support both video and audio', () => {
    expect(pickMimeType(() => true, true)).toBe('video/webm;codecs=vp9,opus');
    expect(pickMimeType((t) => t.startsWith('video/mp4'), true)).toBe('video/mp4');
  });
});

describe('context menu placement', () => {
  it('keeps the menu inside the viewport', async () => {
    const { clampToViewport } = await import('../src/components/ContextMenu.js');
    expect(clampToViewport(100, 100, 180, 200, 1000, 800)).toEqual({ left: 100, top: 100 });
    expect(clampToViewport(950, 700, 180, 200, 1000, 800)).toEqual({ left: 812, top: 592 });
    expect(clampToViewport(-5, 2, 180, 200, 1000, 800)).toEqual({ left: 8, top: 8 });
  });
});

describe('default session name', () => {
  it('numbers after the existing sessions and skips taken names', async () => {
    const { defaultSessionName } = await import('../src/components/AskDialog.js');
    expect(defaultSessionName('3x3', [])).toBe('3x3 session 1');
    expect(defaultSessionName('3x3', ['a', 'b'])).toBe('3x3 session 3');
    expect(defaultSessionName('3x3', ['3x3 session 2', 'x'])).toBe('3x3 session 3');
    expect(defaultSessionName('3x3', ['3x3 session 2', '3x3 session 3'])).toBe('3x3 session 4');
  });
});

import { countsForPersonalBest } from '../src/pb.js';
describe('practice scrambles and records', () => {
  it('only WCA (or untyped) solves count for personal bests', () => {
    expect(countsForPersonalBest({})).toBe(true);
    expect(countsForPersonalBest({ scrambleType: 'wca' })).toBe(true);
    expect(countsForPersonalBest({ scrambleType: 'pll' })).toBe(false);
  });
});
