import { describe, expect, it } from 'vitest';
import { FACES, SOLVED_FACELETS, WCA_SCHEME, type FrameObservation, type ViewSide } from '@cube/contracts';
import { applyMoves, isSolved, parseAlg } from '@cube/engine';
import { decodeObservations } from '../src/decode.js';
import { reconstruct, withConfidence } from '../src/reconstruction.js';

const SIDES: [ViewSide, string][] = [['up', 'U'], ['front', 'F'], ['right', 'R']];

/** Perfect readings of three sides of `facelets` held in the solved orientation. */
function view(facelets: string, frame: number): FrameObservation {
  return {
    frame, tMs: frame * 33, cubeFound: true,
    sides: SIDES.map(([side, face]) => {
      const f = FACES.indexOf(face as (typeof FACES)[number]);
      return { side, stickers: Array.from({ length: 9 }, (_, i) => ({ color: WCA_SCHEME[facelets[f * 9 + i] as keyof typeof WCA_SCHEME], confidence: 1 })) };
    }),
  };
}

describe('decoder alternatives', () => {
  it('returns other solved paths, worse than the chosen one, which give per-step confidences', () => {
    const scramble = "R U F'";
    const solution = parseAlg("F U' R'");
    let st = applyMoves(SOLVED_FACELETS, parseAlg(scramble));
    const obs: FrameObservation[] = [];
    for (let k = 0; k <= solution.length; k++) {
      for (let r = 0; r < 4; r++) obs.push(view(st, obs.length));
      if (k < solution.length) st = applyMoves(st, [solution[k]!]);
    }
    const d = decodeObservations(obs, scramble, { beam: 200, alternatives: 5 });
    expect(d.moves.map((m) => m.move)).toEqual(solution);
    expect(d.alternatives!.length).toBeGreaterThan(0);
    for (const a of d.alternatives!) {
      expect(isSolved(applyMoves(applyMoves(SOLVED_FACELETS, parseAlg(scramble)), a.moves.map((m) => m.move)))).toBe(true);
      expect(a.score).toBeLessThanOrEqual(d.score);
    }
    const best = { moves: d.moves.map((m) => m.move), score: d.score };
    const r = withConfidence(reconstruct(scramble, best.moves), best, d.alternatives!.map((a) => ({ moves: a.moves.map((m) => m.move), score: a.score })), 1.5);
    for (const s of r.steps) expect(s.confidence).toBeGreaterThan(0.5);
    expect(decodeObservations(obs, scramble, { beam: 200 }).alternatives).toBeUndefined();
  });
});
