import { useEffect, useRef, useState } from 'react';
import { db } from '../data/db.js';
import { createScene, resolutionScale } from '../wallpaper/draw.js';
import { gradientCss, isActive, type Wallpaper as WallpaperSettings } from '../wallpaper/model.js';
import './Wallpaper.css';

const FRAME_MS = 1000 / 30;
const MAX_DPR = 1.5;
/** Animation time shown in the still frame (reduced motion, solving, hidden tab). */
const STILL_T = 6;

/** An object URL for a stored wallpaper picture; null while loading or when the picture is not on this device. */
export function useWallpaperUrl(id: string | undefined): { url: string | null; missing: boolean } {
  const [state, setState] = useState<{ id: string; url: string | null; missing: boolean } | null>(null);
  useEffect(() => {
    if (!id) return;
    let url: string | null = null;
    let cancelled = false;
    void db.wallpapers.get(id).then((row) => {
      if (cancelled) return;
      if (!row) return setState({ id, url: null, missing: true });
      url = URL.createObjectURL(row.blob);
      setState({ id, url, missing: false });
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  if (!id || !state || state.id !== id) return { url: null, missing: false };
  return { url: state.url, missing: state.missing };
}

const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Draws an animated preset on a canvas: 30 fps, DPR capped, one still frame instead when `still`. */
function AnimatedCanvas({ animated, still }: { animated: WallpaperSettings['animated']; still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const params = useRef(animated);
  params.current = animated;
  const redraw = useRef<() => void>(() => {});
  const preset = animated.preset;

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const scene = createScene(preset, 7);
    let t = STILL_T;
    let frames = 0;
    let raf = 0;
    let last = 0;
    let running = false;
    const dpr = () => Math.min(window.devicePixelRatio || 1, MAX_DPR) * resolutionScale(preset);
    const size = () => {
      const k = dpr();
      const w = Math.max(1, Math.round(el.clientWidth * k));
      const h = Math.max(1, Math.round(el.clientHeight * k));
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
    };
    const draw = () => {
      scene.draw(ctx, el.width, el.height, t, params.current);
      frames++;
      el.dataset.frames = String(frames);
    };
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      t += dt * params.current.speed;
      scene.step(dt, params.current);
      draw();
    };
    const start = () => {
      if (running || still || document.hidden) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };
    const still1 = () => {
      size();
      if (still) {
        // Warm the simulation so a still particle or star field is populated like a live one.
        scene.step(0.5, params.current);
      }
      draw();
    };
    redraw.current = () => {
      if (!running) draw();
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    const ro = new ResizeObserver(() => {
      size();
      draw();
    });
    ro.observe(el);
    document.addEventListener('visibilitychange', onVisibility);
    el.dataset.state = still ? 'still' : 'running';
    still1();
    start();
    return () => {
      stop();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      redraw.current = () => {};
    };
  }, [preset, still]);

  // Colour, speed and intensity changes while a still frame is showing.
  const key = JSON.stringify(animated);
  useEffect(() => redraw.current(), [key]);

  return <canvas ref={canvas} className="wallpaper-canvas" data-preset={preset} />;
}

/**
 * The wallpaper behind the whole app: a fixed, click-through layer above the
 * theme's own background and below every panel. `paused` freezes an animation
 * to a still frame (while a solve runs).
 */
export function Wallpaper({ wallpaper: w, paused = false, reducedMotion = false }: { wallpaper: WallpaperSettings; paused?: boolean; reducedMotion?: boolean }) {
  const { url } = useWallpaperUrl(w.kind === 'image' ? w.image?.id : undefined);
  const [osReduced, setOsReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setOsReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const active = isActive(w);
  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.wallpaper = 'on';
    return () => {
      delete document.documentElement.dataset.wallpaper;
    };
  }, [active]);

  if (!active) return null;
  const still = osReduced || reducedMotion || (paused && w.pauseWhileSolving);
  const fit = w.image?.fit ?? 'cover';
  return (
    <div className="wallpaper" aria-hidden="true" data-kind={w.kind}>
      <div className="wallpaper-art" style={w.blur > 0 ? { filter: `blur(${w.blur}px)`, transform: 'scale(1.06)' } : undefined}>
        {w.kind === 'gradient' && <div className="wallpaper-fill" style={{ background: gradientCss(w.gradient) }} />}
        {w.kind === 'image' && url && (
          <div
            className="wallpaper-fill"
            data-fit={fit}
            style={{
              backgroundImage: `url("${url}")`,
              backgroundSize: fit === 'tile' ? 'auto' : fit,
              backgroundRepeat: fit === 'tile' ? 'repeat' : 'no-repeat',
              backgroundPosition: 'center',
            }}
          />
        )}
        {w.kind === 'animated' && <AnimatedCanvas animated={w.animated} still={still} />}
      </div>
      {w.dim > 0 && <div className="wallpaper-dim" style={{ opacity: w.dim }} />}
    </div>
  );
}
