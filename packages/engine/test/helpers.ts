import type { Move } from '@cube/contracts';
import { AMOUNTS, FAMILIES } from '../src/cubie.js';

/** Seeded PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomMoves(rand: () => number, n: number): Move[] {
  return Array.from({ length: n }, () => ({
    family: FAMILIES[Math.floor(rand() * FAMILIES.length)]!,
    amount: AMOUNTS[Math.floor(rand() * AMOUNTS.length)]!,
  }));
}
