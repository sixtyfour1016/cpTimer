/** Pure step functions for the particle and starfield wallpapers (seeded, no DOM). */

export const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Positions are 0..1 of the canvas, velocities in canvas-widths per second. */
export interface Particle { x: number; y: number; vx: number; vy: number; r: number; phase: number; tint: 0 | 1 }

export const particleCount = (intensity: number): number => Math.round(20 + intensity * 80);

export function initParticles(n: number, rng: () => number): Particle[] {
  return Array.from({ length: n }, () => ({
    x: rng(),
    y: rng(),
    vx: (rng() - 0.5) * 0.04,
    vy: -0.01 - rng() * 0.04,
    r: 1 + rng() * 3.5,
    phase: rng() * Math.PI * 2,
    tint: rng() < 0.5 ? 0 : 1,
  }));
}

/** Moves particles by dt seconds (scaled by speed); they wrap around the edges. Mutates and returns the array. */
export function stepParticles(ps: Particle[], dt: number, speed: number): Particle[] {
  for (const p of ps) {
    p.x += p.vx * dt * speed + Math.sin(p.phase + p.y * 6) * 0.002 * dt * speed;
    p.y += p.vy * dt * speed;
    p.x = ((p.x % 1) + 1) % 1;
    p.y = ((p.y % 1) + 1) % 1;
  }
  return ps;
}

/** x, y in -1..1 around the centre; z in (0, 1], 1 = far, near 0 = at the viewer. */
export interface Star { x: number; y: number; z: number }

export const starCount = (intensity: number): number => Math.round(60 + intensity * 340);

export function initStars(n: number, rng: () => number): Star[] {
  return Array.from({ length: n }, () => ({ x: rng() * 2 - 1, y: rng() * 2 - 1, z: 0.05 + rng() * 0.95 }));
}

/** Flies the stars towards the viewer; one that passes it is respawned far away. */
export function stepStars(stars: Star[], dt: number, speed: number, rng: () => number): Star[] {
  for (const s of stars) {
    s.z -= 0.12 * dt * speed;
    if (s.z <= 0.02) {
      s.x = rng() * 2 - 1;
      s.y = rng() * 2 - 1;
      s.z = 1;
    }
  }
  return stars;
}

/** Screen position of a star as fractions of the canvas, and its size factor. */
export const projectStar = (s: Star): { x: number; y: number; size: number } => ({
  x: 0.5 + (s.x / s.z) * 0.5,
  y: 0.5 + (s.y / s.z) * 0.5,
  size: 1 - s.z,
});
