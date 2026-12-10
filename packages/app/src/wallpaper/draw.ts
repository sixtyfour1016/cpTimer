/** Canvas 2D drawing for the animated presets. Takes a context and sizes; nothing here touches the DOM. */
import { mixHex, withAlpha, type Wallpaper } from './model.js';
import { initParticles, initStars, mulberry32, particleCount, projectStar, starCount, stepParticles, stepStars, type Particle, type Star } from './sim.js';

type Anim = Wallpaper['animated'];
export interface Scene {
  /** Advances the simulation by dt seconds (already scaled by speed where the preset needs it). */
  step(dt: number, a: Anim): void;
  /** Draws one frame at animation time t seconds. */
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, a: Anim): void;
}

const third = (a: Anim) => a.colours[2] ?? a.colours[1];
const base = (a: Anim, k: number) => mixHex(a.colours[0], '#000000', k);

function aurora(): Scene {
  return {
    step() {},
    draw(ctx, w, h, t, a) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = base(a, 0.7);
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      const cols = [a.colours[1], third(a), mixHex(a.colours[1], third(a), 0.5)];
      cols.forEach((c, i) => {
        const g = ctx.createLinearGradient(0, h * 0.1, 0, h * 0.85);
        g.addColorStop(0, withAlpha(c, 0));
        g.addColorStop(0.45, withAlpha(c, 0.9 * a.intensity));
        g.addColorStop(1, withAlpha(c, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, h);
        const steps = 24;
        for (let s = 0; s <= steps; s++) {
          const x = (s / steps) * w;
          const u = s / steps;
          const y = h * (0.32 + i * 0.12) + Math.sin(u * 5 + t * 0.35 + i * 2) * h * 0.1 + Math.sin(u * 11 - t * 0.5 + i) * h * 0.04;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    },
  };
}

function drift(): Scene {
  return {
    step() {},
    draw(ctx, w, h, t, a) {
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, base(a, 0.35));
      g.addColorStop(1, base(a, 0.75));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const cols = [a.colours[1], third(a), mixHex(a.colours[1], a.colours[0], 0.4)];
      const r = Math.max(w, h) * 0.55;
      cols.forEach((c, i) => {
        const x = w * (0.5 + 0.38 * Math.sin(t * 0.21 + i * 2.1));
        const y = h * (0.5 + 0.38 * Math.cos(t * 0.17 + i * 1.7));
        const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
        rg.addColorStop(0, withAlpha(c, 0.75 * a.intensity));
        rg.addColorStop(1, withAlpha(c, 0));
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);
      });
    },
  };
}

function particles(seed: number): Scene {
  let ps: Particle[] = [];
  const rng = mulberry32(seed);
  return {
    step(dt, a) {
      const n = particleCount(a.intensity);
      if (ps.length !== n) ps = initParticles(n, rng);
      stepParticles(ps, dt, a.speed);
    },
    draw(ctx, w, h, t, a) {
      const n = particleCount(a.intensity);
      if (ps.length !== n) ps = initParticles(n, rng);
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, base(a, 0.55));
      g.addColorStop(1, base(a, 0.85));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const unit = Math.min(w, h) / 600 + 0.5;
      for (const p of ps) {
        const c = p.tint === 0 ? a.colours[1] : third(a);
        const px = p.x * w;
        const py = p.y * h;
        const r = p.r * unit * (1 + 0.2 * Math.sin(t + p.phase));
        const rg = ctx.createRadialGradient(px, py, 0, px, py, r * 4);
        rg.addColorStop(0, withAlpha(c, 0.8));
        rg.addColorStop(0.25, withAlpha(c, 0.25));
        rg.addColorStop(1, withAlpha(c, 0));
        ctx.fillStyle = rg;
        ctx.fillRect(px - r * 4, py - r * 4, r * 8, r * 8);
      }
    },
  };
}

function starfield(seed: number): Scene {
  let stars: Star[] = [];
  const rng = mulberry32(seed);
  return {
    step(dt, a) {
      const n = starCount(a.intensity);
      if (stars.length !== n) stars = initStars(n, rng);
      stepStars(stars, dt, a.speed, rng);
    },
    draw(ctx, w, h, _t, a) {
      const n = starCount(a.intensity);
      if (stars.length !== n) stars = initStars(n, rng);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = base(a, 0.9);
      ctx.fillRect(0, 0, w, h);
      const unit = Math.max(w, h) / 900 + 0.5;
      const span = Math.max(w, h);
      for (const s of stars) {
        const { x, y, size } = projectStar(s);
        const px = w / 2 + (x - 0.5) * span * 1.1;
        const py = h / 2 + (y - 0.5) * span * 1.1;
        if (px < -4 || py < -4 || px > w + 4 || py > h + 4) continue;
        ctx.fillStyle = withAlpha(s.x > 0 ? a.colours[1] : third(a), 0.25 + size * 0.75);
        const r = (0.4 + size * 2) * unit;
        ctx.fillRect(px - r / 2, py - r / 2, r, r);
      }
    },
  };
}

function waves(): Scene {
  return {
    step() {},
    draw(ctx, w, h, t, a) {
      ctx.globalCompositeOperation = 'source-over';
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, base(a, 0.3));
      g.addColorStop(1, base(a, 0.8));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      const cols = [a.colours[1], third(a), a.colours[1], third(a)];
      cols.forEach((c, i) => {
        ctx.fillStyle = withAlpha(c, (0.12 + 0.35 * a.intensity) * (0.55 + i * 0.15));
        ctx.beginPath();
        ctx.moveTo(0, h);
        const steps = 32;
        for (let s = 0; s <= steps; s++) {
          const u = s / steps;
          const y = h * (0.45 + i * 0.13) + Math.sin(u * (3 + i) * 2 + t * (0.5 + i * 0.15) * (i % 2 ? -1 : 1)) * h * (0.05 + 0.01 * i);
          ctx.lineTo(u * w, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      });
    },
  };
}

export function createScene(preset: Anim['preset'], seed = 1): Scene {
  switch (preset) {
    case 'aurora': return aurora();
    case 'gradient-drift': return drift();
    case 'particles': return particles(seed);
    case 'starfield': return starfield(seed);
    case 'waves': return waves();
  }
}

/** Presets made of big soft shapes can be drawn at low resolution; the browser scales them up. */
export const resolutionScale = (preset: Anim['preset']): number => (preset === 'aurora' || preset === 'gradient-drift' ? 0.5 : 1);
