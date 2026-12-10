import { describe, expect, it } from 'vitest';
import { EVENT_SHORTCUTS, INPUT_KEYS, matchesShortcut } from '../src/commands.js';
import { EVENTS } from '../src/events.js';

type Mods = Partial<Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>>;
const key = (code: string, k: string, mods: Mods = {}) =>
  ({ code, key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

describe('matchesShortcut', () => {
  it("reads csTimer's Ctrl+1/2/3 as the Control key on every platform", () => {
    for (const mac of [false, true]) {
      expect(matchesShortcut(key('Digit2', '2', { ctrlKey: true }), 'Ctrl+2', mac)).toBe(true);
      expect(matchesShortcut(key('Digit2', '2', { metaKey: true }), 'Ctrl+2', mac)).toBe(false);
      expect(matchesShortcut(key('Digit2', '2', { ctrlKey: true, altKey: true }), 'Ctrl+2', mac)).toBe(false);
    }
  });

  it('keeps Mod as Cmd on a Mac and Ctrl elsewhere', () => {
    expect(matchesShortcut(key('KeyK', 'k', { metaKey: true }), 'Mod+K', true)).toBe(true);
    expect(matchesShortcut(key('KeyK', 'k', { ctrlKey: true }), 'Mod+K', true)).toBe(false);
    expect(matchesShortcut(key('KeyK', 'k', { ctrlKey: true }), 'Mod+K', false)).toBe(true);
  });

  it('tells Alt+C from Alt+Shift+C and Ctrl+Alt+T from Alt+T', () => {
    expect(matchesShortcut(key('KeyC', 'ç', { altKey: true }), 'Alt+C', false)).toBe(true);
    expect(matchesShortcut(key('KeyC', 'C', { altKey: true, shiftKey: true }), 'Alt+C', false)).toBe(false);
    expect(matchesShortcut(key('KeyC', 'C', { altKey: true, shiftKey: true }), 'Alt+Shift+C', false)).toBe(true);
    expect(matchesShortcut(key('KeyT', 't', { altKey: true, ctrlKey: true }), 'Ctrl+Alt+T', false)).toBe(true);
    expect(matchesShortcut(key('KeyT', 't', { altKey: true, ctrlKey: true }), 'Alt+T', false)).toBe(false);
  });
});

describe('csTimer key tables', () => {
  it('name real events, once each, with distinct keys', () => {
    const ids = new Set(EVENTS.map((e) => e.id));
    for (const [, id] of EVENT_SHORTCUTS) expect(ids.has(id), id).toBe(true);
    expect(new Set(EVENT_SHORTCUTS.map(([k]) => k)).size).toBe(EVENT_SHORTCUTS.length);
    expect(new Set(INPUT_KEYS.map(([k]) => k)).size).toBe(INPUT_KEYS.length);
  });

  it('keeps only timed and typed input shortcuts in the MVP', () => {
    expect(INPUT_KEYS.map(([, mode]) => mode)).toEqual(['timer', 'typing']);
  });
});
