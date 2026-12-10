import { describe, expect, it } from 'vitest';
import { formatMs, formatResult, parseTime } from '../src/index.js';

describe('formatMs', () => {
  it.each([
    [0, '0.00'],
    [9_999, '9.99'],
    [12_345, '12.34'],
    [62_340, '1:02.34'],
    [3_723_450, '1:02:03.45'],
  ])('%i ms truncates to %s', (ms, text) => expect(formatMs(ms)).toBe(text));

  it('rounds averages, carrying into minutes', () => {
    expect(formatMs(12_345, { mode: 'round' })).toBe('12.35');
    expect(formatMs(59_996, { mode: 'round' })).toBe('1:00.00');
  });

  it('supports other precisions', () => {
    expect(formatMs(12_345, { decimals: 3 })).toBe('12.345');
    expect(formatMs(12_345, { decimals: 1 })).toBe('12.3');
    expect(formatMs(62_345, { decimals: 0 })).toBe('1:02');
  });

  it('shows DNF and missing values', () => {
    expect(formatMs(Infinity)).toBe('DNF');
    expect(formatMs(NaN)).toBe('-');
    expect(() => formatMs(-1)).toThrow(RangeError);
  });
});

describe('formatResult', () => {
  it('marks penalties', () => {
    expect(formatResult({ timeMs: 12_340, penalty: 'OK' })).toBe('12.34');
    expect(formatResult({ timeMs: 12_340, penalty: '+2' })).toBe('14.34+');
    expect(formatResult({ timeMs: 12_340, penalty: 'DNF' })).toBe('DNF(12.34)');
  });
});

describe('parseTime', () => {
  it.each([
    ['12.34', 12_340],
    ['12.3', 12_300],
    ['12', 120],
    ['12.0', 12_000],
    ['1:02.5', 62_500],
    ['1:02:03.456', 3_723_456],
    ['1234', 12_340],
    ['10234', 62_340],
    ['  9.87 ', 9_870],
  ])('reads %s', (text, ms) => expect(parseTime(text)).toBe(ms));

  it.each(['', 'abc', '1:60', '1:75.00', '12.3456', '-1', '1:2:3:4'])('rejects %j', (text) =>
    expect(parseTime(text)).toBeNull(),
  );

  it('round-trips formatted times', () => {
    for (const ms of [0, 9_990, 62_340, 3_723_450]) expect(parseTime(formatMs(ms))).toBe(ms);
  });
});
