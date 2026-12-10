/**
 * Live scramble check: while `enabled` (camera on, a 3x3 scramble shown, timer idle or inspecting), frames go
 * to the local vision server as fast as it takes them (about 8 a second) and its readings are added up by
 * @cube/decoder's scramble check. A new scramble starts over. The preview uses finalized poses so
 * sticker evidence can keep the live orientation tied to the correct faces as the cube turns.
 */
import { useEffect, useRef, useState } from 'react';
import type { FrameObservation } from '@cube/contracts';
import { addScrambleFrame, checkScramble, startScrambleCheck, type ScrambleCheckResult } from '@cube/decoder';
import { applyMoves, parseAlg } from '@cube/engine';
import { frameGrabber, visionFrame, visionHealthy, visionReset } from './visionClient.js';
import { liveCubePose, SOLVED_CUBE, type LivePose } from './camera-pose-track.js';

import type { CubeBox, LiveCubeBox } from './framing.js';

export type VisionStatus = 'off' | 'connecting' | 'running' | 'no-server';

export interface ScrambleCheckView {
  status: VisionStatus;
  result: ScrambleCheckResult | null;
  /** A layer was seen turning in the last moments: the cube is still being scrambled, so no verdict yet. */
  scrambling?: boolean;
  /** The cube's latest pose in the camera (tMs on the loop's own clock), for the preview to tilt with. */
  pose?: LivePose;
  box?: LiveCubeBox;
}

/** How long after the last turn seen the cube counts as still being scrambled. */
const SCRAMBLING_MS = 1500;
const turning = (o: FrameObservation) => Boolean(o.midTurn) || (o.motion ?? []).some((c) => c.confidence > 0.5);

/** Shortest gap between frames: the server answers when its fitter has the frame's pose, which paces the loop. */
const INTERVAL_MS = 50;


/**
 * The next live pose. Ignore duplicate or out-of-order observations.
 */
export function nextLivePose(pose: LivePose | undefined, o: FrameObservation, reference: string): LivePose | undefined {
  if (pose && o.tMs <= pose.tMs) return pose;
  return liveCubePose(o, reference, pose) ?? pose;
}

export function useScrambleCheck(stream: MediaStream | null, scramble: string | null, enabled: boolean, track = false): ScrambleCheckView {
  const [view, setView] = useState<ScrambleCheckView>({ status: 'off', result: null });
  const attempt = useRef(0);

  useEffect(() => {
    if ((!enabled && !track) || !stream) {
      setView({ status: 'off', result: null });
      return;
    }
    let stopped = false;
    const run = ++attempt.current;
    const grabber = frameGrabber(stream);
    setView({ status: 'connecting', result: null });
    void (async () => {
      if (!(await visionHealthy())) {
        if (!stopped) setView({ status: 'no-server', result: null });
        return;
      }
      await visionReset().catch(() => {});
      let state = enabled && scramble ? startScrambleCheck(scramble) : null;
      let reference = SOLVED_CUBE;
      try { if (scramble) reference = applyMoves(SOLVED_CUBE, parseAlg(scramble)); } catch { /* not a 3x3 scramble: poses stay unmatched */ }
      let pose: LivePose | undefined;
      const t0 = performance.now();
      let box: LiveCubeBox | undefined;
      let lastTurn = -Infinity;
      while (!stopped && run === attempt.current) {
        const started = performance.now();
        try {
          const jpeg = await grabber.grab();
          if (jpeg) {
            const { observations } = await visionFrame(jpeg, performance.now() - t0);
            for (const o of observations) {
              const found = (o as FrameObservation & { cubeBox?: CubeBox }).cubeBox;
              if (found && o.cubeFound) box = { ...found, seenAt: t0 + o.tMs };
              if (!state || !scramble) continue;
              // The finalized pose and centre readings are for the same frame.
              pose = nextLivePose(pose, o, reference);
              // While the cube is being turned it is not in the scramble's state yet: what was seen so far
              // is out of date, so start the evidence over.
              if (turning(o)) { lastTurn = performance.now(); state = startScrambleCheck(scramble); continue; }
              state = addScrambleFrame(state, o);
            }

            const scrambling = performance.now() - lastTurn < SCRAMBLING_MS;
            if (!stopped) setView({ status: 'running', result: state ? checkScramble(state) : null, scrambling, pose, box });
          }
        } catch {
          if (!stopped) setView((v) => ({ ...v, status: 'no-server' }));
          return;
        }
        await new Promise((r) => setTimeout(r, Math.max(0, INTERVAL_MS - (performance.now() - started))));
      }
    })();
    return () => {
      stopped = true;
      grabber.stop();
    };
  }, [enabled, stream, scramble, track]);

  return view;
}
