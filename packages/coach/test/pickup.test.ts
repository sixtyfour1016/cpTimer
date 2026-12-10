import { describe, expect, it } from 'vitest';
import type { TimedMove } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, parseAlg } from '@cube/engine';
import type { Solve } from '@cube/timer';
import { scrambledFacelets } from '@cube/timer';
import { analyse, pickupPrefixAlg, splitAtPickup, toSolveRecord } from '../src/index.js';

const SCRAMBLE = "R U R' U' F2 D L2 B";

const at = (alg: string, start: number, step = 100, duration = step): TimedMove[] =>
  parseAlg(alg).map((move, i) => ({ move, startMs: start + i * step, endMs: start + i * step + duration, confidence: 1 }));
const inspect = (alg: string): TimedMove[] => parseAlg(alg).map((move) => ({ move, startMs: 0, endMs: 0, confidence: 1 }));
const fmt = (ms: readonly TimedMove[]) => pickupPrefixAlg(ms);

describe('splitAtPickup', () => {
  it('leaves a solve without inspection moves alone', () => {
    const ms = at("R U R'", 50);
    const r = splitAtPickup(ms);
    expect(r.prefix).toEqual([]);
    expect(r.moves).toEqual(ms);
  });

  it('separates leading rotations at time 0', () => {
    const solve = at("R U", 120);
    const r = splitAtPickup([...inspect("y x'"), ...solve]);
    expect(fmt(r.prefix)).toBe("y x'");
    expect(r.moves).toEqual(solve);
  });

  it('separates turns made during inspection, including negative times', () => {
    const neg = at("R y", -900, 100, 0);
    const solve = at("U F", 0);
    const r = splitAtPickup([...neg, ...solve]);
    expect(fmt(r.prefix)).toBe('R y');
    expect(r.moves).toEqual(solve);
  });

  it('does not take a real first turn at 0 or a later rotation', () => {
    const ms = [...at('R', 0, 100, 100), ...inspect('y')];
    const r = splitAtPickup(ms);
    expect(r.prefix).toEqual([]);
    expect(r.moves).toHaveLength(2);
  });

  it('applying prefix then solve moves equals applying all moves in order', () => {
    const all = [...inspect('y x'), ...at("R U R'", 80)];
    const r = splitAtPickup(all);
    const start = applyMoves(scrambledFacelets(SCRAMBLE), r.prefix.map((m) => m.move));
    const viaSplit = applyMoves(start, r.moves.map((m) => m.move));
    const direct = applyMoves(scrambledFacelets(SCRAMBLE), all.map((m) => m.move));
    expect(viaSplit).toBe(direct);
  });
});

describe('toSolveRecord with inspection moves', () => {
  it('counts only moves after pickup and starts from the oriented cube', () => {
    const solveMoves = at(formatAlg(invertAlg(parseAlg(SCRAMBLE))), 100, 100, 80);
    const solve = {
      id: 's', scramble: SCRAMBLE, timeMs: 100 + solveMoves.length * 100,
      reconstruction: { source: 'virtual', moves: [...inspect('y y2'), ...solveMoves] },
    };
    const rec = toSolveRecord(solve as unknown as Solve & { reconstruction: never });
    expect(rec.moves).toHaveLength(solveMoves.length);
    expect(rec.startState).toBe(applyMoves(scrambledFacelets(SCRAMBLE), parseAlg('y y2')));
    const a = analyse(rec);
    expect(a.moveCount).toBe(solveMoves.length);
    expect(a.rotationCount).toBe(0);
  });
});
