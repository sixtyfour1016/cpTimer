import { describe, expect, it } from 'vitest';
import { parseAlg } from '@cube/engine';
import type { Move } from '@cube/contracts';
import { reconstructionMoveTokens } from '../src/components/reconstruction-display.js';

const move = (family: Move['family'], amount: Move['amount']): Move => ({ family, amount });

describe('reconstruction move presentation', () => {
  it('compacts same-direction quarter turns for every outer face without losing flick direction', () => {
    for (const face of ['U', 'R', 'F', 'D', 'L', 'B'] as const) {
      expect(reconstructionMoveTokens([move(face, 1), move(face, 1)])).toEqual([`${face}2`]);
      expect(reconstructionMoveTokens([move(face, -1), move(face, -1)])).toEqual([`${face}2'`]);
      expect(parseAlg(`${face}2'`)).toEqual([move(face, 2)]);
    }
  });

  it('keeps native half turns and mixed-direction turns distinct', () => {
    expect(reconstructionMoveTokens([move('R', 2)])).toEqual(['R2']);
    expect(reconstructionMoveTokens([move('R', 1), move('R', -1)])).toEqual(['R', "R'"]);
    expect(reconstructionMoveTokens([move('R', -1), move('R', 1)])).toEqual(["R'", 'R']);
  });

  it('does not compact through rotations, wide turns, slices, or unrelated faces', () => {
    expect(reconstructionMoveTokens([
      move('R', 1), move('x', 1), move('R', 1),
      move('r', 1), move('r', 1), move('M', 1), move('M', 1),
      move('U', 1), move('F', 1),
    ])).toEqual(['R', 'x', 'R', 'r', 'r', 'M', 'M', 'U', 'F']);
  });
});
