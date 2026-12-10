import { describe, expect, it } from 'vitest';
import { filterOptions } from '../src/components/Select.js';

const opts = [
  { value: '333', label: '3x3x3 Cube' },
  { value: '333oh', label: '3x3x3 One-Handed' },
  { value: 'minx', label: 'Megaminx' },
];

describe('filterOptions', () => {
  it('keeps everything for an empty query', () => expect(filterOptions(opts, '  ')).toHaveLength(3));
  it('matches every word, case-insensitively', () => {
    expect(filterOptions(opts, '3x3 hand').map((o) => o.value)).toEqual(['333oh']);
    expect(filterOptions(opts, 'one HAND').map((o) => o.value)).toEqual(['333oh']);
    expect(filterOptions(opts, 'mega').map((o) => o.value)).toEqual(['minx']);
  });
});
