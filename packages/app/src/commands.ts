/**
 * Every user action as a command: shown in the command palette (Ctrl/Cmd+K)
 * and, when it has one, bound to a keyboard shortcut. One list drives both,
 * so they can never disagree.
 */

import type { EventId } from '@cube/timer';
import type { InputMode } from './data/settings.js';

export interface Command {
  id: string;
  title: string;
  /** Grouping in the palette. */
  section: 'Solve' | 'Scramble' | 'Session' | 'View' | 'Data';
  /** e.g. "Alt+2". Matched by matchesShortcut(). */
  shortcut?: string;
  run: () => void;
  /** Hidden from the palette and shortcuts when false. */
  enabled?: boolean;
  /** A second key for a command already in the palette: the shortcut works, the palette does not list it again. */
  hidden?: boolean;
}

/** cpTimer event switching: cube sizes by digit, other events by mnemonic. */
export const EVENT_SHORTCUTS: ReadonlyArray<readonly [string, EventId]> = [
  ['Q', 'sq1'],
  ['2', '222'],
  ['3', '333'],
  ['4', '444'],
  ['5', '555'],
  ['6', '666'],
  ['7', '777'],
  ['K', 'clock'],
  ['M', 'minx'],
  ['P', 'pyram'],
  ['S', 'skewb'],
];

/** MVP input shortcuts: timed solves and manual entry. */
export const INPUT_KEYS: ReadonlyArray<readonly [string, InputMode, string]> = [
  ['T', 'timer', 'timer'],
  ['I', 'typing', 'type times in'],
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * "Mod" means Cmd on Apple devices and Ctrl elsewhere; "Ctrl" is the Control
 * key everywhere (csTimer's Ctrl+1/2/3 and Ctrl+Z are Control on a Mac too).
 */
export function matchesShortcut(e: KeyboardEvent, shortcut: string, mac = isMac): boolean {
  const parts = shortcut.split('+');
  const key = parts.pop()!.toLowerCase();
  const want = new Set(parts.map((p) => p.toLowerCase()));
  const ctrl = want.has('ctrl') || (want.has('mod') && !mac);
  const meta = want.has('mod') && mac;
  if (e.ctrlKey !== ctrl || e.metaKey !== meta) return false;
  if (want.has('alt') !== e.altKey || want.has('shift') !== e.shiftKey) return false;
  // Alt changes e.key on macOS (Alt+2 types ™), so compare the physical key.
  const pressed = e.code.startsWith('Digit')
    ? e.code.slice(5)
    : e.code.startsWith('Key')
      ? e.code.slice(3).toLowerCase()
      : e.key.toLowerCase();
  return pressed === key || e.key.toLowerCase() === key;
}

export const shortcutLabel = (shortcut: string): string =>
  shortcut
    .replace('Ctrl', isMac ? '⌃' : 'Ctrl')
    .replace('Mod', isMac ? '⌘' : 'Ctrl')
    .replace('Alt', isMac ? '⌥' : 'Alt')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓');
