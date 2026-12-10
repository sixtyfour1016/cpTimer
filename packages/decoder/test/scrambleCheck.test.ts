import { describe, expect, it } from 'vitest';
import { FACES, SOLVED_FACELETS, WCA_SCHEME, type Face, type FrameObservation, type ViewSide } from '@cube/contracts';
import { applyMoves, parseAlg } from '@cube/engine';
import { CAM } from '../src/decode.js';
import { addScrambleFrame, checkScramble, startScrambleCheck } from '../src/scrambleCheck.js';

const SCRAMBLE = "R' L2 F L2 U R D F' U2 L B2 D2 F2 L2 B2 R2 U F2 B2 L2 D";
const SIDES: ViewSide[] = ['up', 'right', 'front', 'down', 'left', 'back'];

/** Seeded RNG (mulberry32). */
function rng(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** What the camera sees of `facelets` held in orientation `rot`: up, front and right sides, optional misreads. */
function view(facelets: string, rot: number, misread = 0, rand = rng(1)): FrameObservation {
  const cols = Object.values(WCA_SCHEME);
  const sides = (['up', 'front', 'right'] as ViewSide[]).map((side) => {
    const k = SIDES.indexOf(side);
    return {
      side,
      stickers: Array.from({ length: 9 }, (_, i) => {
        let color = WCA_SCHEME[facelets[CAM[rot]![k * 9 + i]!] as Face];
        if (rand() < misread) color = cols[Math.floor(rand() * 6)]!;
        return { color, confidence: 0.95 };
      }),
    };
  });
  return { frame: 0, tMs: 0, cubeFound: true, sides };
}

/** Two holds that together show all six faces (each shows three). */
function holds(): [number, number] {
  for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) {
    const shown = new Set<number>();
    for (const r of [a, b]) for (const k of [0, 1, 2]) shown.add(Math.floor(CAM[r]![k * 9 + 4]! / 9));
    if (shown.size === 6) return [a, b];
  }
  throw new Error('no pair');
}

function run(facelets: string, frames: number[], misread = 0, scramble = SCRAMBLE) {
  const rand = rng(7);
  let s = startScrambleCheck(scramble);
  for (const r of frames) s = addScrambleFrame(s, view(facelets, r, misread, rand));
  return checkScramble(s);
}

describe('scramble check', () => {
  const expected = applyMoves(SOLVED_FACELETS, parseAlg(SCRAMBLE));
  const [a, b] = holds();

  it('confirms a correct scramble once all six faces are shown', () => {
    const r = run(expected, [...Array(5).fill(a), ...Array(5).fill(b)]);
    expect(r.status).toBe('ok');
    expect(r.mismatches).toHaveLength(0);
    expect(r.showNext).toHaveLength(0);
  });

  it('asks for the hidden faces when only one side of the cube was shown', () => {
    const r = run(expected, Array(8).fill(a));
    expect(r.status).toBe('incomplete');
    expect(r.showNext).toHaveLength(3);
    expect(r.faces.filter((f) => f.seen === 9)).toHaveLength(3);
  });

  it('outvotes occasional misreads', () => {
    const r = run(expected, [...Array(12).fill(a), ...Array(12).fill(b)], 0.08);
    expect(r.status).toBe('ok');
  });

  it('works for any way of holding the cube', () => {
    for (let rot = 0; rot < 24; rot++) expect(run(expected, Array(4).fill(rot)).mismatches).toHaveLength(0);
  });

  const moves = SCRAMBLE.split(' ');
  const cases: [string, string, string][] = [
    ['skipped', [...moves.slice(0, 6), ...moves.slice(7)].join(' '), 'move 7 (D) was skipped'],
    ['wrong-amount', [...moves.slice(0, 10), 'B', ...moves.slice(11)].join(' '), 'move 11 (B2) was turned as B'],
    ['extra-turn', `${SCRAMBLE} R'`, "an extra R' after the scramble"],
    ['skipped', moves.slice(0, -1).join(' '), 'move 21 (D) was skipped'],
  ];
  for (const [kind, done, text] of cases) {
    it(`spots a scramble mistake: ${text}`, () => {
      const actual = applyMoves(SOLVED_FACELETS, parseAlg(done));
      const r = run(actual, [...Array(6).fill(a), ...Array(6).fill(b)]);
      expect(r.status).toBe('wrong');
      expect(r.diagnosis?.kind).toBe(kind);
      expect(r.diagnosis?.description).toBe(text);
      // The fix really takes the cube to the scramble.
      expect(applyMoves(actual, parseAlg(r.diagnosis!.fix))).toBe(expected);
    });
  }

  it('flags a wrong cube even before every face is shown', () => {
    const actual = applyMoves(SOLVED_FACELETS, parseAlg(`${SCRAMBLE} U`));
    const shows = [a, b].find((rot) => [0, 1, 2].some((k) => Math.floor(CAM[rot]![k * 9 + 4]! / 9) !== 0)) ?? a;
    const r = run(actual, Array(6).fill(shows));
    expect(['wrong', 'incomplete']).toContain(r.status);
  });

  it('names mismatched stickers by face colour and position', () => {
    const actual = applyMoves(SOLVED_FACELETS, parseAlg(`${SCRAMBLE} R`));
    const r = run(actual, [...Array(6).fill(a), ...Array(6).fill(b)]);
    expect(r.mismatches.length).toBeGreaterThan(4);
    for (const m of r.mismatches) {
      expect(m.expected).not.toBe(m.seen);
      expect(WCA_SCHEME[FACES[Math.floor(m.facelet / 9)]!]).toBe(m.faceColor);
    }
  });

  it('treats a consistent white-as-blue misread as unsure, not a wrong cube', () => {
    let s = startScrambleCheck(SCRAMBLE);
    for (const rot of [...Array(6).fill(a), ...Array(6).fill(b)]) {
      const obs = view(expected, rot);
      // The camera reads every white sticker on its front side as blue (shadow / steep angle).
      const front = obs.sides.find((x) => x.side === 'front')!;
      front.stickers = front.stickers.map((r, i) => (i !== 4 && r.color === 'W' ? { ...r, color: 'B' } : r));
      s = addScrambleFrame(s, obs);
    }
    const r = checkScramble(s);
    expect(r.mismatches.length).toBeGreaterThan(0);
    expect(r.status).toBe('unsure');
    expect(r.mismatches.every((m) => m.likelyMisread && m.expected === 'W' && m.seen === 'B')).toBe(true);
  });
});


/**
 * Measured colours under warm light: orange and yellow are close (and the detector's labels swap them
 * half the time), each face has its own shading, and every reading is noisy.
 */
const WARM: Record<string, [number, number, number]> = { W: [80, 6, 22], Y: [76, 6, 62], G: [52, -38, 34], B: [38, 4, -30], R: [44, 52, 40], O: [62, 30, 58] };
function warmView(facelets: string, rot: number, rand: () => number): FrameObservation {
  const sides = (['up', 'front', 'right'] as ViewSide[]).map((side, si) => {
    const k = SIDES.indexOf(side);
    const shade = [4, 0, -8][si]!;
    return {
      side, view: 0.8,
      stickers: Array.from({ length: 9 }, (_, i) => {
        const truth = WCA_SCHEME[facelets[CAM[rot]![k * 9 + i]!] as Face];
        const base = WARM[truth]!;
        const lab = [base[0] + shade + (rand() - 0.5) * 10, base[1] + (rand() - 0.5) * 8, base[2] + (rand() - 0.5) * 8];
        const swap = (truth === 'O' || truth === 'Y') && rand() < 0.5;
        return { color: swap ? (truth === 'O' ? 'Y' : 'O') : truth, confidence: 0.9, lab };
      }),
    };
  });
  return { frame: 0, tMs: 0, cubeFound: true, sides } as FrameObservation;
}
function runWarm(facelets: string, frames: number[], scramble = SCRAMBLE) {
  const rand = rng(11);
  let s = startScrambleCheck(scramble);
  for (const r of frames) s = addScrambleFrame(s, warmView(facelets, r, rand));
  return checkScramble(s);
}

describe('scramble check by relative colour', () => {
  const expected = applyMoves(SOLVED_FACELETS, parseAlg(SCRAMBLE));
  const [a, b] = holds();
  const moves = SCRAMBLE.split(' ');

  it('calls a correct scramble right from one hold, despite orange/yellow label swaps', () => {
    for (const rot of [a, b, 5, 17]) {
      const r = runWarm(expected, Array(10).fill(rot));
      expect(r.probability!).toBeGreaterThanOrEqual(0.95);
      expect(r.status).toBe('ok');
    }
  });

  it('does not call it right after a single frame', () => {
    expect(runWarm(expected, [a]).status).not.toBe('ok');
  });

  const cases: [string, string][] = [
    [[...moves.slice(0, 6), ...moves.slice(7)].join(' '), 'move 7 (D) was skipped'],
    [[...moves.slice(0, 10), 'B', ...moves.slice(11)].join(' '), 'move 11 (B2) was turned as B'],
    [`${SCRAMBLE} R'`, "an extra R' after the scramble"],
  ];
  for (const [done, description] of cases) {
    it(`finds the mistake: ${description}`, () => {
      const r = runWarm(applyMoves(SOLVED_FACELETS, parseAlg(done)), [...Array(6).fill(a), ...Array(6).fill(b)]);
      expect(r.status).toBe('wrong');
      expect(r.probability!).toBeLessThanOrEqual(0.05);
      expect(r.diagnosis?.description).toBe(description);
    });
  }

  it('says wrong (without a diagnosis) for a cube scrambled some other way', () => {
    const other = applyMoves(SOLVED_FACELETS, parseAlg("R U R' U' F2 D L2"));
    const r = runWarm(other, [...Array(6).fill(a), ...Array(6).fill(b)]);
    expect(r.status).toBe('wrong');
  });
});
