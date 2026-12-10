/** Live scramble preview: orient from camera measurements without predicting past them. */
import { useEffect, useRef, useState } from 'react';
import { combine, inverse, mix, viewForPose, viewPose, type Orientation } from './pov.js';
import { DEFAULT_VIEW } from './focus.js';
import { stateAt } from './state.js';

export const HOME_VIEW = viewPose(DEFAULT_VIEW);
const TAU_MS = 100;
const NOISE_DOT = Math.cos(0.5 * Math.PI / 360);

/** A calibrated pose is absolute; otherwise keep the first pose relative to the default view. */
export function tiltView(q: Orientation, scramble: string, transform: Orientation | null, anchor: Orientation | null): Orientation | undefined {
  try {
    const state = stateAt(scramble, [], 0);
    const view = viewForPose(transform ? combine(transform, q) : q, state);
    if (transform) return view;
    if (!anchor) return HOME_VIEW;
    return combine(combine(HOME_VIEW, inverse(viewForPose(anchor, state))), view);
  } catch {
    return undefined;
  }
}

/** Smooth toward measured orientations, with a small deadband for stationary readings. */
export function smoothToward(from: Orientation, to: Orientation, dt: number): Orientation {
  const dot = Math.abs(from.reduce((sum, v, i) => sum + v * to[i]!, 0));
  return dot >= NOISE_DOT ? from : mix(from, to, 1 - Math.exp(-dt / TAU_MS));
}

export function useLiveTilt(pose: { q: Orientation; tMs: number } | undefined, scramble: string | null, transform: Orientation | null, enabled: boolean): Orientation | undefined {
  const [rotation, setRotation] = useState<Orientation>();
  const anchor = useRef<Orientation | null>(null);
  const target = useRef<Orientation>(undefined);
  const current = useRef<Orientation>(undefined);

  // Change the relative anchor only when the reference changes, never on loss of detection.
  useEffect(() => { anchor.current = null; }, [scramble, transform]);

  useEffect(() => {
    if (!enabled || !pose || !scramble) return;
    if (!transform && !anchor.current) anchor.current = pose.q;
    const next = tiltView(pose.q, scramble, transform, anchor.current);
    if (next) target.current = next;
  }, [pose, scramble, transform, enabled]);

  useEffect(() => {
    if (!enabled) {
      const wasFollowing = current.current !== undefined;
      current.current = undefined;
      target.current = undefined;
      anchor.current = null;
      if (wasFollowing) {
        setRotation(HOME_VIEW);
        const t = setTimeout(() => setRotation(undefined), 50);
        return () => clearTimeout(t);
      }
      return;
    }
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const dt = Math.min(100, now - last);
      last = now;
      // A missed detection leaves the last measured orientation in place.
      if (target.current) {
        const prev = current.current ?? HOME_VIEW;
        const next = smoothToward(prev, target.current, dt);
        current.current = next;
        if (next !== prev) setRotation(next);
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled]);

  return rotation;
}
