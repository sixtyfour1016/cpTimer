/**
 * Reconstructs filmed solves one at a time: the solve's clip goes to cpTimer's local model service (which fits the
 * solve's frames), the observations are decoded into moves in a worker, and the moves are saved on the solve
 * as a `video` reconstruction. Runs in the background; the status says what it is doing.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FrameObservation, TimedMove } from '@cube/contracts';
import type { Penalty } from '@cube/timer';
import { db, loadSettings } from '../data/db.js';
import type { OrientationColour } from '../data/settings.js';
import type { DecodeReply, DecodeRequest } from './decode.worker.js';
import { FINISH_GRACE_MS, finishPenaltyPatch } from './finish-penalty.js';
import { LOCAL_VISION_ENABLED, ClipJobGone, visionClipStart, visionClipWait, visionHealthy } from './visionClient.js';
import { cameraBoxTrack } from '../share/follow.js';

/** Colour to the fixed face it is the centre of (U white, F green, R red, D yellow, L orange, B blue). */
const FACE_OF: Record<OrientationColour, string> = { white: 'U', yellow: 'D', green: 'F', blue: 'B', red: 'R', orange: 'L' };

export type ReconstructStatus =
  | { stage: 'idle' }
  | { stage: 'reading'; solveId: string; fraction: number; queued: number }
  | { stage: 'decoding'; solveId: string; queued: number }
  | { stage: 'done'; solveId: string; moves: number; solved: boolean; finishPenalty: Penalty | null }
  | { stage: 'failed'; solveId: string; reason: string };

/** `jobId`: the local fitter's job for this solve's clip, once sent (it keeps running across page reloads). */
interface Job { solveId: string; scramble: string; jobId?: string; modelFiles?: readonly File[] }

/** Reconstructions not finished yet, kept across page reloads (per browser; the work itself is on the server). */
const SAVED_KEY = 'cube-timer:reconstruct-queue';
function loadSaved(): Job[] {
  try { const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]') as unknown; return Array.isArray(v) ? (v as Job[]) : []; } catch { return []; }
}
function save(jobs: Job[]): void {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(jobs)); } catch { /* storage unavailable: a reload starts over */ }
}

/** A decoded move is seen once the turn has finished: give it a short duration ending there. */
const TURN_MS = 80;

function decodeInWorker(req: DecodeRequest): Promise<DecodeReply> {
  return new Promise((resolve) => {
    const w = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<DecodeReply>) => { resolve(e.data); w.terminate(); };
    w.onerror = (e) => { resolve({ ok: false, error: e.message || 'decoder crashed' }); w.terminate(); };
    w.postMessage(req);
  });
}

export interface VideoReconstruct {
  status: ReconstructStatus;
  /** Solves waiting their turn (not the one being worked on). */
  queued: readonly string[];
  enqueue: (solveId: string, scramble: string, modelFiles?: readonly File[]) => void;
  report: (solveId: string, reason: string) => void;
}

export function useVideoReconstruct(): VideoReconstruct {
  const [status, setStatus] = useState<ReconstructStatus>({ stage: 'idle' });
  const [queued, setQueued] = useState<readonly string[]>([]);
  const queue = useRef<Job[]>([]);
  const current = useRef<Job | null>(null);
  const persist = useCallback(() => {
    save([...(current.current ? [current.current] : []), ...queue.current].filter((job) => !job.modelFiles));
    setQueued(queue.current.map((j) => j.solveId));
  }, []);
  const busy = useRef(false);
  const alive = useRef(true);
  // Set on every mount: React's Strict Mode unmounts and remounts once in development.
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const pump = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length && alive.current) {
      const job = queue.current.shift()!;
      current.current = job;
      persist();
      const queued = queue.current.length;
      try {
        const video = await db.videos.get(job.solveId);
        if (!video) throw new Error('no video saved for this solve');
        const { startMs, stopMs } = video.markers;
        setStatus({ stage: 'reading', solveId: job.solveId, fraction: 0, queued });
        const onProgress = (fraction: number) => alive.current && setStatus({ stage: 'reading', solveId: job.solveId, fraction, queued });
        let observations: FrameObservation[] | null = null;
        if (job.modelFiles) {
          const { observeBrowserVideo } = await import('./browser-model-observe.js');
          observations = await observeBrowserVideo(video.blob, job.modelFiles, Math.max(0, startMs - 350), Math.min(video.markers.durationMs, stopMs + FINISH_GRACE_MS), onProgress);
          console.info('Browser reconstruction: fitted frames', observations.filter((o) => o.cubeFound).length, 'of', observations.length);
        } else if (job.jobId) {
          // Picked up after a page reload: the server kept fitting meanwhile.
          try { observations = await visionClipWait(job.jobId, onProgress); } catch (err) { if (!(err instanceof ClipJobGone)) throw err; }
        }
        if (!observations) {
          if (!LOCAL_VISION_ENABLED) throw new Error('Choose the two ONNX model files to reconstruct on this device.');
          if (!(await visionHealthy())) throw new Error('cpTimer model service is not ready.');
          console.info('reconstruct: sending clip', job.solveId, video.blob.size, 'bytes', video.markers);
          job.jobId = await visionClipStart(video.blob, { startMs, stopMs, scramble: job.scramble, solveId: job.solveId });
          persist();
          observations = await visionClipWait(job.jobId, onProgress);
        }
        setStatus({ stage: 'decoding', solveId: job.solveId, queued });
        // The solver's own last-layer algorithms (from the alg sheet) are tried before the reference ones.
        const ownAlgs = (await db.algSheet.toArray()).map((e) => e.alg?.trim() ?? '').filter(Boolean);
        const { cuberPov, povTransform } = (await db.solves.get(job.solveId)) ?? {};
        const orient = (await loadSettings()).solvingOrientation;
        const orientation = orient && { top: FACE_OF[orient.top], front: FACE_OF[orient.front] };
        const reply = await decodeInWorker({ observations, scramble: job.scramble, startMs, stopMs, ownAlgs, orientation, cuberPov, povTransform: povTransform ?? undefined });
        if (!reply.ok) throw new Error(reply.error);
        if (job.modelFiles && !reply.solved) throw new Error('The reconstruction did not replay to a solved cube. No result was saved.');
        const confidence = reply.solved ? 0.9 : 0.6;
        const moves: TimedMove[] = reply.moves.map((m) => {
          // Inspection rotations end before the start (that is what marks them as inspection); others are instant.
          if (m.rotation) { const t = m.tMs < startMs ? -1 : Math.round(m.tMs - startMs); return { move: m.move, startMs: t, endMs: t, confidence }; }
          const end = Math.max(0, Math.round(m.tMs - startMs));
          return { move: m.move, startMs: Math.max(0, end - TURN_MS), endMs: end, confidence };
        });
        const finishPenalty = await db.transaction('rw', db.solves, async () => {
          const row = await db.solves.get(job.solveId);
          if (!row) return null;
          const patch = finishPenaltyPatch(row, reply.finish);
          await db.solves.update(job.solveId, { reconstruction: { source: 'video', moves }, cameraPoses: reply.cameraPoses, cameraTrack: cameraBoxTrack(observations), ...patch });
          return patch.videoPenalty?.applied ?? null;
        });
        setStatus({ stage: 'done', solveId: job.solveId, moves: moves.length, solved: reply.solved, finishPenalty });
      } catch (err) {
        console.error('reconstruct', job.solveId, err);
        setStatus({ stage: 'failed', solveId: job.solveId, reason: err instanceof Error ? err.message : String(err) });
      }
      current.current = null;
      persist();
    }
    busy.current = false;
  }, [persist]);

  // After a reload, carry on with what was unfinished (once, though Strict Mode mounts twice).
  const resumed = useRef(false);
  useEffect(() => {
    if (!LOCAL_VISION_ENABLED || resumed.current) return;
    resumed.current = true;
    const saved = loadSaved();
    if (!saved.length) return;
    queue.current.push(...saved.filter((j) => !queue.current.some((q) => q.solveId === j.solveId)));
    persist();
    void pump();
  }, [persist, pump]);

  const enqueue = useCallback((solveId: string, scramble: string, modelFiles?: readonly File[]) => {
    if (!modelFiles && !LOCAL_VISION_ENABLED) return;
    if (current.current?.solveId === solveId || queue.current.some((j) => j.solveId === solveId)) return;
    queue.current.push({ solveId, scramble, modelFiles });
    persist();
    void pump();
  }, [persist, pump]);

  const report = useCallback((solveId: string, reason: string) => {
    console.warn('reconstruct skipped', solveId, reason);
    setStatus({ stage: 'failed', solveId, reason });
  }, []);

  return { status, queued, enqueue, report };
}

/** Short text on how this solve's reconstruction is going or went. */
export function reconstructNote(s: ReconstructStatus): string | null {
  switch (s.stage) {
    case 'reading': return `Reading video${s.fraction ? ` ${Math.round(100 * s.fraction)}%` : '…'}`;
    case 'decoding': return 'Working out the moves…';
    case 'done': return s.finishPenalty
      ? `Done: ${s.moves} moves. ${s.finishPenalty} from the camera finish check.`
      : s.solved ? `Done: ${s.moves} moves.` : `Done: ${s.moves} moves, but they don't end solved.`;
    case 'failed': return `Couldn't reconstruct: ${s.reason}`;
    default: return null;
  }
}

/**
 * How far a solve's reconstruction has got, 0..1, or null when it isn't being reconstructed. Reading the
 * video is most of the wait (to 0.85); working out the moves is the rest.
 */
export function reconstructProgress(r: Pick<VideoReconstruct, 'status' | 'queued'>, solveId: string): number | null {
  const s = r.status;
  if (s.stage === 'reading' && s.solveId === solveId) return 0.85 * s.fraction;
  if (s.stage === 'decoding' && s.solveId === solveId) return 0.9;
  return r.queued.includes(solveId) ? 0 : null;
}
