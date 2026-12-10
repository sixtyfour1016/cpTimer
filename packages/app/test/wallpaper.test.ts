import { describe, expect, it } from 'vitest';
import { DEFAULT_WALLPAPER, imageError, isActive, mixHex, normaliseWallpaper, withPreset } from '../src/wallpaper/model.js';
import { initParticles, initStars, mulberry32, projectStar, starCount, stepParticles, stepStars } from '../src/wallpaper/sim.js';
import { withDefaults } from '../src/data/settings.js';

describe('wallpaper model', () => {
  it('defaults for missing or garbage storage', () => {
    for (const bad of [undefined, null, 'x', 7, [], { kind: 'nope', dim: 'a', gradient: 3, animated: [] }]) {
      expect(normaliseWallpaper(bad)).toEqual(DEFAULT_WALLPAPER);
    }
    expect(DEFAULT_WALLPAPER.kind).toBe('none');
    expect(DEFAULT_WALLPAPER.pauseWhileSolving).toBe(true);
    expect(withDefaults(undefined).wallpaper).toEqual(DEFAULT_WALLPAPER);
  });
  it('clamps numbers and fixes colours', () => {
    const w = normaliseWallpaper({
      kind: 'animated',
      dim: 5,
      blur: -3,
      gradient: { from: 'red', to: '#ABCDEF', angle: 999 },
      animated: { preset: 'waves', speed: 100, intensity: 0, colours: ['#FFFFFF', 'bad'] },
    });
    expect(w.kind).toBe('animated');
    expect(w.dim).toBe(0.8);
    expect(w.blur).toBe(0);
    expect(w.gradient).toEqual({ from: DEFAULT_WALLPAPER.gradient.from, to: '#abcdef', angle: 360 });
    expect(w.animated.speed).toBe(2);
    expect(w.animated.intensity).toBe(0.1);
    expect(w.animated.colours[0]).toBe('#ffffff');
    expect(w.animated.colours[1]).toBe('#22d3ee');
  });
  it('keeps a valid image reference only', () => {
    expect(normaliseWallpaper({ kind: 'image', image: { id: 'abc', fit: 'tile' } }).image).toEqual({ id: 'abc', fit: 'tile' });
    expect(normaliseWallpaper({ image: { id: 'abc', fit: 'weird' } }).image?.fit).toBe('cover');
    expect(normaliseWallpaper({ image: { id: 3 } }).image).toBeUndefined();
  });
  it('is idempotent', () => {
    const w = normaliseWallpaper({ kind: 'gradient', dim: 0.4, blur: 9, animated: { colours: ['#112233', '#445566', '#778899'] } });
    expect(normaliseWallpaper(w)).toEqual(w);
  });
  it('is active only when something shows', () => {
    expect(isActive(DEFAULT_WALLPAPER)).toBe(false);
    expect(isActive({ ...DEFAULT_WALLPAPER, kind: 'image' })).toBe(false);
    expect(isActive({ ...DEFAULT_WALLPAPER, kind: 'image', image: { id: 'a', fit: 'cover' } })).toBe(true);
    expect(isActive({ ...DEFAULT_WALLPAPER, kind: 'animated' })).toBe(true);
  });
  it('checks uploads', () => {
    expect(imageError({ type: 'image/png', size: 1000 })).toBeNull();
    expect(imageError({ type: 'application/pdf', size: 1000 })).toMatch(/PNG/);
    expect(imageError({ type: 'image/webp', size: 9 * 1048576 })).toMatch(/limit/);
  });
  it('mixes colours and switches preset colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(withPreset(DEFAULT_WALLPAPER, 'starfield').animated.colours[0]).toBe('#05060f');
  });
});

describe('wallpaper simulation', () => {
  it('is deterministic for a seed', () => {
    const a = initParticles(10, mulberry32(3));
    const b = initParticles(10, mulberry32(3));
    expect(a).toEqual(b);
  });
  it('keeps particles inside the canvas', () => {
    const ps = initParticles(50, mulberry32(1));
    for (let i = 0; i < 500; i++) stepParticles(ps, 0.1, 2);
    for (const p of ps) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(1);
    }
  });
  it('does not move at speed zero dt', () => {
    const ps = initParticles(5, mulberry32(1));
    const before = JSON.stringify(ps);
    stepParticles(ps, 0, 1);
    expect(JSON.stringify(ps)).toBe(before);
  });
  it('flies stars closer and respawns them far', () => {
    const rng = mulberry32(2);
    const stars = initStars(starCount(0.5), rng);
    const z0 = stars.map((s) => s.z);
    stepStars(stars, 0.1, 1, rng);
    stars.forEach((s, i) => expect(s.z).toBeLessThan(z0[i]!));
    for (let i = 0; i < 300; i++) stepStars(stars, 0.1, 2, rng);
    for (const s of stars) {
      expect(s.z).toBeGreaterThan(0.02);
      expect(s.z).toBeLessThanOrEqual(1);
    }
    expect(projectStar({ x: 0, y: 0, z: 1 })).toEqual({ x: 0.5, y: 0.5, size: 0 });
  });
});
