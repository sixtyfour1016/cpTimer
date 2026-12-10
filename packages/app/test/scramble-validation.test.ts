import { describe, expect, it } from 'vitest';
import { scrambleLines, validateScrambles } from '../src/components/scramble-validation.js';

describe('validateScrambles', () => {
  it('accepts valid 3x3 notation, including wide moves, slices, rotations and parentheses', () => {
    expect(validateScrambles("R U R' U' F2 B D L2", '3x3x3')).toBeNull();
    expect(validateScrambles('Rw Uw2 r u M E S x y z2', '3x3x3')).toBeNull();
    expect(validateScrambles("(R U) R2'", '3x3x3')).toBeNull();
  });

  it('rejects the unknown token and names its line', () => {
    const issue = validateScrambles("R U X2 Q'", '3x3x3');
    expect(issue).toEqual({
      line: 1,
      token: 'X2',
      message: 'Line 1: "X2" is not valid move notation.',
    });
  });

  it('reports the line number of a bad line after valid ones, counting blank lines', () => {
    const text = "R U R' U'\n\nF B Q\nD2";
    expect(validateScrambles(text, '3x3x3')).toMatchObject({ line: 3, token: 'Q' });
  });

  it('rejects a line with a lone unknown character glued to valid moves', () => {
    expect(validateScrambles('RXU', '3x3x3')).toMatchObject({ line: 1, token: 'RXU' });
  });

  it('rejects layer prefixes and malformed amounts', () => {
    expect(validateScrambles('3Uw', '3x3x3')).toMatchObject({ line: 1, token: '3Uw' });
    expect(validateScrambles('R3', '3x3x3')).toMatchObject({ line: 1, token: 'R3' });
  });

  it('rejects a line that contains no moves', () => {
    expect(validateScrambles('R U\n()', '3x3x3')).toMatchObject({ line: 2, token: '()' });
  });

  it('does not check puzzles without a parser', () => {
    expect(validateScrambles('3Uw 2Rw Q', '5x5x5')).toBeNull();
    expect(validateScrambles('U4 R2 Q', 'clock')).toBeNull();
  });

  it('accepts empty input', () => {
    expect(validateScrambles('', '3x3x3')).toBeNull();
    expect(validateScrambles('\n  \n', '3x3x3')).toBeNull();
  });
});

describe('scrambleLines', () => {
  it('trims lines and drops blank ones', () => {
    expect(scrambleLines('  R U  \n\n F \n')).toEqual(['R U', 'F']);
  });
});
