/**
 * Time formatting and parsing for display and manual entry.
 *
 * Singles are truncated (a stackmat shows 9.999 s as 9.99), while averages are
 * rounded to the nearest unit (WCA regulation 9f2). Callers choose which by
 * passing `mode`.
 */
import { effectiveMs, type Result } from './result.js';

export type Decimals = 0 | 1 | 2 | 3;
export type RoundMode = 'truncate' | 'round';

export interface FormatOptions {
  decimals?: Decimals;
  mode?: RoundMode;
}

/**
 * Formats a time in milliseconds as `s.cc`, `m:ss.cc` or `h:mm:ss.cc`.
 * `Infinity` (a DNF average) formats as "DNF" and `NaN` (not enough solves) as "-".
 */
export function formatMs(ms: number, { decimals = 2, mode = 'truncate' }: FormatOptions = {}): string {
  if (Number.isNaN(ms)) return '-';
  if (ms === Infinity) return 'DNF';
  if (ms < 0) throw new RangeError(`negative time: ${ms}`);

  const unitMs = 10 ** (3 - decimals);
  const units = mode === 'round' ? Math.round(ms / unitMs) : Math.floor(ms / unitMs);
  const totalSeconds = Math.floor((units * unitMs) / 1000);
  const fraction = units % 10 ** decimals;

  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const seconds = totalSeconds % 60;

  let text: string;
  if (hours > 0) text = `${hours}:${pad(minutes)}:${pad(seconds)}`;
  else if (minutes > 0) text = `${minutes}:${pad(seconds)}`;
  else text = String(seconds);

  return decimals === 0 ? text : `${text}.${String(fraction).padStart(decimals, '0')}`;
}

/** A single result as shown in a times list: "12.34", "14.34+", "DNF(12.34)". */
export function formatResult(result: Result, options: FormatOptions = {}): string {
  switch (result.penalty) {
    case 'OK':
      return formatMs(result.timeMs, options);
    case '+2':
      return `${formatMs(effectiveMs(result), options)}+`;
    case 'DNF':
      return `DNF(${formatMs(result.timeMs, options)})`;
  }
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * Parses manually typed times. Accepts "12.34", "1:02.5", "1:02:03.4", and the
 * digits-only shorthand most timers use for typing ("1234" = 12.34, "12" = 0.12,
 * "10234" = 1:02.34). Returns null for anything else.
 */
export function parseTime(input: string): number | null {
  const text = input.trim();
  if (/^\d+$/.test(text)) return parseDigits(text);

  const match = /^(?:(\d+):)?(?:(\d+):)?(\d+)(?:\.(\d{1,3}))?$/.exec(text);
  if (!match) return null;
  const [, a, b, s, frac = ''] = match;
  const [h, m] = b !== undefined ? [Number(a), Number(b)] : [0, Number(a ?? 0)];
  const sec = Number(s);
  if ((a !== undefined && sec >= 60) || (b !== undefined && m >= 60)) return null;
  return ((h * 60 + m) * 60 + sec) * 1000 + Number(frac.padEnd(3, '0'));
}

/** Digits-only entry: the last two digits are centiseconds, then seconds, minutes, hours. */
function parseDigits(digits: string): number | null {
  const padded = digits.padStart(8, '0');
  const h = Number(padded.slice(0, -6));
  const m = Number(padded.slice(-6, -4));
  const s = Number(padded.slice(-4, -2));
  const cs = Number(padded.slice(-2));
  if (m >= 60 || s >= 60) return null;
  return ((h * 60 + m) * 60 + s) * 1000 + cs * 10;
}
