import { applyMove, parseAlg } from '@cube/engine';
import { CUBE_FACES, type CubeFace } from '../cube/appearance.js';

export const SOLVED_FACELETS = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

/** Facelets after applying `scramble` to a solved cube; null/invalid gives `fallback` (default solved). */
export function netFacelets(scramble: string | null, fallback: string = SOLVED_FACELETS): string {
  if (!scramble) return SOLVED_FACELETS;
  try {
    let s: string = SOLVED_FACELETS;
    for (const m of parseAlg(scramble)) s = applyMove(s, m);
    return s;
  } catch {
    return fallback;
  }
}

export interface NetSticker {
  face: CubeFace;
  /** Index 0..53 into the facelet string. */
  index: number;
  x: number;
  y: number;
}

/** Cross layout in sticker units: 12 wide, 9 tall. U above F, L F R B in a row, D below F. */
export const NET_COLS = 12;
export const NET_ROWS = 9;
const ORIGIN: Record<CubeFace, [number, number]> = {
  U: [3, 0],
  L: [0, 3],
  F: [3, 3],
  R: [6, 3],
  B: [9, 3],
  D: [3, 6],
};

/** Top-left cell of every sticker (one unit = one sticker pitch). */
export function netStickers(): NetSticker[] {
  const out: NetSticker[] = [];
  CUBE_FACES.forEach((face, f) => {
    const [ox, oy] = ORIGIN[face];
    for (let i = 0; i < 9; i++) out.push({ face, index: f * 9 + i, x: ox + (i % 3), y: oy + Math.floor(i / 3) });
  });
  return out;
}

/** Faces whose block origin is in the layout, for drawing the dark body behind each. */
export const netFaceOrigins = (): { face: CubeFace; x: number; y: number }[] =>
  CUBE_FACES.map((face) => ({ face, x: ORIGIN[face][0], y: ORIGIN[face][1] }));
