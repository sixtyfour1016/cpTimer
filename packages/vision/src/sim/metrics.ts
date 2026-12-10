/** Scoring observations against renderer ground truth. */
import type { FrameObservation } from '@cube/contracts';
import type { FrameTruth } from './render.js';

export interface Tally {
  frames: number;
  found: number;
  sideCorrect: number;
  coloured: number;
  correct: number;
  confidentWrong: number;
  /** Visible truth stickers on correctly labelled sides that came back null. */
  missed: number;
  truthVisible: number;
  midTurnFlags: number;
  /** All visible truth stickers, and how many of them came back with the right colour. */
  allVisible: number;
  readCorrect: number;
}

export const emptyTally = (): Tally => ({
  frames: 0, found: 0, sideCorrect: 0, coloured: 0, correct: 0, confidentWrong: 0, missed: 0, truthVisible: 0, midTurnFlags: 0, allVisible: 0, readCorrect: 0,
});

/** Add one frame (callers skip mid-turn truth frames, as the acceptance criteria do). */
export function score(t: Tally, obs: FrameObservation, truth: FrameTruth): void {
  if (!truth.cubeVisible) return;
  t.frames++;
  for (const g of Object.values(truth.sides)) t.allVisible += g!.filter(Boolean).length;
  if (obs.midTurn) t.midTurnFlags++;
  if (!obs.cubeFound) return;
  t.found++;
  let sidesOk = obs.sides.length > 0;
  for (const s of obs.sides) {
    const truthGrid = truth.sides[s.side];
    if (!truthGrid) {
      sidesOk = false;
      t.coloured += s.stickers.filter((r) => r.color).length;
      t.confidentWrong += s.stickers.filter((r) => r.color && r.confidence > 0.9).length;
      continue;
    }
    let agree = 0;
    let both = 0;
    s.stickers.forEach((r, i) => {
      const tc = truthGrid[i];
      if (tc) t.truthVisible++;
      if (tc && !r.color) t.missed++;
      if (!r.color) return;
      t.coloured++;
      // A partly covered sticker read correctly is a correct reading.
      const ok = r.color === (tc ?? truth.colors[s.side][i]);
      if (ok) t.correct++;
      if (ok && tc) t.readCorrect++;
      else if (r.confidence > 0.9) t.confidentWrong++;
      if (tc) {
        both++;
        if (ok) agree++;
      }
    });
    if (both > 0 && agree / both < 0.7) sidesOk = false;
  }
  if (sidesOk) t.sideCorrect++;
}

export function summary(t: Tally): Record<string, string> {
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(2)}%` : 'n/a');
  return {
    frames: String(t.frames),
    cubeFound: pct(t.found, t.frames),
    sideLabelling: pct(t.sideCorrect, t.found),
    colourAccuracy: pct(t.correct, t.coloured),
    confidentWrong: pct(t.confidentWrong, t.coloured),
    stickerRecall: pct(t.truthVisible - t.missed, t.truthVisible),
    coverage: pct(t.readCorrect, t.allVisible),
    midTurnFlagged: pct(t.midTurnFlags, t.frames),
  };
}
