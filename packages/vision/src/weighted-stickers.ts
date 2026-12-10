import type { ColorLabel, StickerReading } from '@cube/contracts';

export type XY = readonly [number, number];
export type StickerQuad = readonly [XY, XY, XY, XY];
export interface StickerPoint { readonly x: number; readonly y: number; readonly color: ColorLabel; readonly confidence: number }

/** Assign each model point to at most one fitted cell. Reject ambiguous overlaps. */
export function assignStickerPoints(quads: readonly (StickerQuad | null)[], points: readonly StickerPoint[]): StickerReading[] {
  const matches: { color: ColorLabel; score: number; confidence: number }[][] = quads.map(() => []);
  for (const p of points) {
    if (![p.x, p.y, p.confidence].every(Number.isFinite) || p.confidence < 0.5 || p.confidence > 1) continue;
    const candidates = quads.flatMap((q, cell) => {
      if (!q) return [];
      const cx = q.reduce((a, v) => a + v[0], 0) / 4;
      const cy = q.reduce((a, v) => a + v[1], 0) / 4;
      const distances = q.map(([x, y], i) => {
        const [u, v] = q[(i + 1) % 4]!;
        const edge = Math.hypot(u - x, v - y);
        if (!(edge > 0)) return -Infinity;
        const cross = (a: number, b: number) => ((u - x) * (b - y) - (v - y) * (a - x)) / edge;
        const half = cross(cx, cy);
        return Math.abs(half) >= 1 ? cross(p.x, p.y) / half : -Infinity;
      });
      const interior = Math.min(...distances);
      return interior >= 0 ? [{ cell, interior }] : [];
    }).sort((a, b) => b.interior - a.interior);
    const first = candidates[0], second = candidates[1];
    if (!first || (second && first.interior - second.interior < 0.20)) continue;
    matches[first.cell]!.push({ color: p.color, score: p.confidence * (0.65 + 0.35 * first.interior), confidence: p.confidence });
  }
  return matches.map(list => {
    list.sort((a, b) => b.score - a.score);
    const best = list[0];
    const rival = list.find(m => m.color !== best?.color);
    return best && (!rival || best.score - rival.score >= 0.08)
      ? { color: best.color, confidence: best.confidence }
      : { color: null, confidence: 0 };
  });
}
