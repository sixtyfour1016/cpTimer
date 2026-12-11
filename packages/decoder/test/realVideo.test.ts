import { describe, expect, it } from 'vitest';
import type { Move, MoveAmount, MoveFamily } from '@cube/contracts';
import { SOLVED_FACELETS } from '@cube/contracts';
import { applyMoves, formatAlg, invertAlg, OLL_ALGS, parseAlg, PLL_ALGS, ROTATIONS, stripRotations } from '@cube/engine';
import { CAM } from '../src/decode.js';
import { cameraTimeline, mergeRepeats, rotationBetween } from '../src/realVideo.js';

function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

describe('camera timeline', () => {
  it('ROTATIONS and CAM describe the same holds', () => {
    // Held as CAM[c], camera facelet j shows fixed facelet CAM[c][j]: the solved cube after ROTATIONS[c].
    for (let c = 0; c < 24; c++) {
      const rotated = applyMoves(SOLVED_FACELETS, ROTATIONS[c]!.moves);
      for (let j = 0; j < 54; j++) expect(rotated[j]).toBe(SOLVED_FACELETS[CAM[c]![j]!]);
    }
  });

  it('rotations between holds compose', () => {
    for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) {
      const s = applyMoves(applyMoves(SOLVED_FACELETS, ROTATIONS[a]!.moves), rotationBetween(a, b));
      expect(s).toBe(applyMoves(SOLVED_FACELETS, ROTATIONS[b]!.moves));
    }
  });

  it('without its rotations it is the decoded turns again', () => {
    const rand = rng(3);
    const fams: MoveFamily[] = ['U', 'D', 'R', 'L', 'F', 'B'];
    const amts: MoveAmount[] = [1, -1, 2];
    const moves = Array.from({ length: 60 }, (_, i) => ({
      move: { family: fams[Math.floor(rand() * 6)]!, amount: amts[Math.floor(rand() * 3)]! } as Move,
      tMs: 1000 + i * 200,
      rot: (Math.floor(i / 10) * 3 + 5) % 24,
    }));
    const tl = cameraTimeline({ moves, states: [], solved: false, log: [], score: 0 }, 1000);
    expect(tl[0]!.tMs).toBeLessThan(1000);
    // Every measured transition and its timestamp remains represented, including repeated face turns.
    expect(applyMoves(SOLVED_FACELETS, stripRotations(tl.map((x) => x.move)))).toBe(applyMoves(SOLVED_FACELETS, moves.map((m) => m.move)));
  });

  it('preserves same-face quarter turns and their individual transition times by default', () => {
    const moves = parseAlg("R' R' F F R2");
    const times = moves.map((_, index) => 100 + index * 100);
    const initial = applyMoves(SOLVED_FACELETS, invertAlg(moves));
    const states = moves.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initial]);
    const out = {
      moves: moves.map((move, index) => ({ move, tMs: times[index]!, rot: 0 })),
      states, solved: true, log: [], score: 0,
    };

    const timeline = cameraTimeline(out, 0);
    const turns = timeline.filter(({ rotation }) => !rotation);

    expect(turns.map(({ move }) => move)).toEqual(moves);
    expect(turns.map(({ tMs }) => tMs)).toEqual(times);
    let replay = initial;
    turns.forEach(({ move }, index) => {
      replay = applyMoves(replay, [move]);
      expect(replay).toBe(states[index + 1]);
    });
  });

  it('does not invent quarter turns when the saved transition is already a half turn', () => {
    const moves = parseAlg('R2');
    const initial = applyMoves(SOLVED_FACELETS, invertAlg(moves));
    const states = moves.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initial]);
    const timeline = cameraTimeline({
      moves: moves.map((move) => ({ move, tMs: 120, rot: 0 })), states, solved: true, log: [], score: 0,
    }, 0);
    expect(timeline.map(({ move }) => move)).toEqual(moves);
    expect(timeline.map(({ tMs }) => tMs)).toEqual([120]);
  });
});

describe('fitted last-layer timeline', () => {
  it('preserves repeated quarter turns in saved OLL and PLL macros with their timestamps', () => {
    const ollIndex = OLL_ALGS.findIndex((alg) => parseAlg(alg).some(({ amount }) => amount === 2));
    const pllEntry = Object.entries(PLL_ALGS).find(([, alg]) => parseAlg(alg).some(({ amount }) => amount === 2));
    expect(ollIndex).toBeGreaterThanOrEqual(0);
    expect(pllEntry).toBeDefined();
    const macros = [
      { oll: `OLL ${ollIndex + 1}`, pll: 'PLL skip', alg: OLL_ALGS[ollIndex]! },
      { oll: 'OLL skip', pll: `${pllEntry![0]}-perm`, alg: pllEntry![1] },
    ];
    for (const macro of macros) {
      const expanded = parseAlg(macro.alg).flatMap((move) => move.amount === 2 && 'URFDLB'.includes(move.family)
        ? [{ family: move.family, amount: 1 as const }, { family: move.family, amount: 1 as const }]
        : [move]);
      const originalState = applyMoves(SOLVED_FACELETS, parseAlg(macro.alg));
      expect(applyMoves(SOLVED_FACELETS, expanded)).toBe(originalState);
      const times = expanded.map((_, index) => 100 + index * 100);
      const initial = applyMoves(SOLVED_FACELETS, invertAlg(expanded));
      const states = expanded.reduce<string[]>((all, move) => [...all, applyMoves(all.at(-1)!, [move])], [initial]);
      const out = {
        moves: expanded.map((move, index) => ({ move, tMs: times[index]!, rot: 0 })),
        states,
        solved: true,
        log: [],
        score: 0,
        lastLayer: { from: 0, view: 0, oll: macro.oll, pll: macro.pll, shown: expanded, shownTimes: times },
      };

      const timeline = cameraTimeline(out, 0);
      expect(timeline.map(({ move }) => move)).toEqual(expanded);
      expect(timeline.map(({ tMs }) => tMs)).toEqual(times);
      let replay = initial;
      timeline.forEach(({ move }, index) => {
        replay = applyMoves(replay, [move]);
        expect(replay).toBe(states[index + 1]);
      });
    }
  });
});

describe('mergeRepeats', () => {
  const t = (alg: string) => alg.split(' ').map((m, i) => ({ move: { family: m[0] as MoveFamily, amount: (m.endsWith('2') ? 2 : m.endsWith("'") ? -1 : 1) as MoveAmount }, tMs: i, rotation: m[0] === 'y' }));
  const text = (x: ReturnType<typeof t>) => x.map((m) => m.move.family + (m.move.amount === 2 ? '2' : m.move.amount === -1 ? "'" : '')).join(' ');
  it('merges and cancels repeated turns', () => {
    expect(text(mergeRepeats(t("D2 D2 U2 U2 D' L L R")))).toBe("D' L2 R");
    expect(text(mergeRepeats(t("R R' U")))).toBe('U');
  });
  it('keeps turns apart across a rotation', () => {
    expect(text(mergeRepeats(t('R y R')))).toBe('R y R');
  });
});
