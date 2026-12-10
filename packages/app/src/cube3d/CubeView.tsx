import { useLayoutEffect, useRef } from 'react';
import type { TimedMove } from '@cube/contracts';
import type { CubeScene, View } from './scene.js';
import { stateAt } from './state.js';
import { DEFAULT_VIEW, easeOutCubic } from './focus.js';
import { dragPose, mix, viewPose, type Orientation } from './pov.js';
import { CUBE_FACES, type CubeAppearance } from '../cube/appearance.js';
import './cube3d.css';

export interface CubeViewProps {
  /** WCA notation, applied from solved (white U, green F). */
  scramble: string;
  /** Times in ms from the timer start. */
  moves: readonly TimedMove[];
  /** Playhead in ms. */
  timeMs: number;
  className?: string;
  /** Camera to glide to (and follow) while the user has not taken over. Null/undefined: leave the camera alone. */
  focus?: View | null;
  /** The user dragged or double-clicked the cube: stop following. */
  onManual?: () => void;
  /** Overrides the CSS-variable colours and picks the model; changing colours repaints live. */
  appearance?: CubeAppearance;
  /** Controlled viewing rotation, independent of the current cube state. */
  rotation?: Orientation;
  onRotate?: (q: Orientation) => void;
}

/**
 * Interactive, animated 3x3 cube drawn with WebGL (three.js, loaded lazily).
 * Colours come from the CSS custom properties --c3-U/R/F/D/L/B and --c3-body;
 * an optional logo on the U centre cap comes from --c3-logo: url(...). All are
 * read once from the element's computed style when the scene is created.
 */
export function CubeView({ scramble, moves, timeMs, className, focus, onManual, appearance, rotation, onRotate }: CubeViewProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const scene = useRef<CubeScene | null>(null);
  const latest = useRef({ scramble, moves, timeMs, rotation, onRotate });
  latest.current = { scramble, moves, timeMs, rotation, onRotate };
  const onManualRef = useRef(onManual);
  onManualRef.current = onManual;
  /** Set by the mount effect: tween the camera to a target. */
  const glide = useRef<((to: View, ms?: number) => void) | null>(null);

  const viewRef = useRef<Orientation>(viewPose(DEFAULT_VIEW));
  const appRef = useRef(appearance);
  appRef.current = appearance;
  const model = appearance?.model;

  const push = () => {
    const s = scene.current;
    if (!s) return;
    const { scramble: sc, moves: mv, timeMs: t, rotation: r } = latest.current;
    try {
      if (r) { viewRef.current = r; s.setRotation(r); }
      s.update(stateAt(sc, mv, t));
    } catch {
      /* invalid scramble: keep the previous picture */
    }
  };

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let anim = 0;
    let drag: { x: number; y: number; id: number } | null = null;
    const setView = (q: Orientation) => { viewRef.current = q; scene.current?.setRotation(q); };

    const tween = (to: View, ms: number) => {
      cancelAnimationFrame(anim);
      const from = viewRef.current;
      const target = viewPose(to);
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / ms);
        setView(mix(from, target, easeOutCubic(k)));
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    };
    glide.current = (to, ms = 450) => { if (!drag) tween(to, ms); };

    const down = (e: PointerEvent) => {
      cancelAnimationFrame(anim);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      root.setPointerCapture(e.pointerId);
    };
    let manualSent = false;
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!manualSent) {
        manualSent = true;
        onManualRef.current?.();
      }
      const q = dragPose(viewRef.current, e.clientX - drag.x, e.clientY - drag.y);
      setView(q);
      latest.current.onRotate?.(q);
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      if (drag && e.pointerId === drag.id) drag = null;
      manualSent = false;
    };
    const reset = () => {
      onManualRef.current?.();
      if (!latest.current.onRotate) tween(DEFAULT_VIEW, 350);
    };
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('dblclick', reset);
    return () => {
      glide.current = null;
      cancelAnimationFrame(anim);
      root.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
      root.removeEventListener('dblclick', reset);
    };
  }, []);

  // The scene is created again only when the model changes; colours update in place below.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let dead = false;
    let made: CubeScene | null = null;
    void import('./scene.js').then(({ createCubeScene }) => {
      if (dead) return;
      try {
        made = createCubeScene(root, () => { /* context lost: browser restores it, we redraw then */ }, appRef.current);
        scene.current = made;
        made.setRotation(viewRef.current);
        push();
      } catch {
        /* WebGL unavailable: show the plain background */
      }
    });
    return () => {
      dead = true;
      made?.dispose();
      if (scene.current === made) scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  const colourKey = appearance ? `${CUBE_FACES.map((f) => appearance.palette[f]).join()}|${appearance.body}` : '';
  useLayoutEffect(() => {
    if (appRef.current) scene.current?.setAppearance(appRef.current);
  }, [colourKey]);

  useLayoutEffect(push, [scramble, moves, timeMs, rotation]);

  const fy = focus?.yaw;
  const fp = focus?.pitch;
  useLayoutEffect(() => {
    if (fy === undefined || fp === undefined) return;
    glide.current?.({ yaw: fy, pitch: fp }, 450);
  }, [fy, fp]);

  return <div ref={rootRef} className={className ? `cube3d ${className}` : 'cube3d'} />;
}
