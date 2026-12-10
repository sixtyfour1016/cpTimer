/**
 * When the camera records, decided from the timer alone (pure, tested):
 * recording starts when inspection starts, or when you start holding if
 * inspection is off, so the clip has the pickup in it; it stops a moment
 * after the timer stops; an attempt that is cancelled is thrown away.
 *
 * Markers place the timer's events on the video's own clock.
 */
import type { FinishedSolve, TimerState } from '@cube/timer';
import { FINISH_GRACE_MS } from './finish-penalty.js';

/** How long to keep recording after the timer stops: the put-down and the reaction. */
export const TAIL_MS = FINISH_GRACE_MS + 300;

/** Timer events in ms from the start of the video. */
export interface VideoMarkers {
  inspectionStartMs: number | null;
  startMs: number;
  stopMs: number;
  /** Length of the recording; WebM from MediaRecorder carries no duration of its own. */
  durationMs: number;
}

export type RecordingAction = 'start' | 'discard' | null;

/** What a timer phase change means for the recorder. A finished solve is handled by `markersFor`. */
export function recordingAction(prev: TimerState['phase'], next: TimerState['phase'], recording: boolean): RecordingAction {
  if (!recording && (next === 'inspecting' || (next === 'holding' && prev === 'idle'))) return 'start';
  // Back to idle without a finish (Escape, or a hold released too early): nothing to keep.
  if (recording && next === 'idle' && prev !== 'running') return 'discard';
  return null;
}

/** Markers for a finished solve recorded from `videoStartMs` (all on the performance.now() clock). */
export function markersFor(videoStartMs: number, finished: FinishedSolve): VideoMarkers {
  const at = (t: number) => Math.max(0, Math.round(t - videoStartMs));
  return {
    inspectionStartMs: finished.inspectionMs === null ? null : at(finished.startMs - finished.inspectionMs),
    startMs: at(finished.startMs),
    stopMs: at(finished.stopMs),
    durationMs: at(finished.stopMs) + TAIL_MS,
  };
}

/** The best format this browser can record. */
export function pickMimeType(isSupported: (type: string) => boolean, withAudio = false): string {
  const options = withAudio ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1', 'video/mp4'];
  return options.find(isSupported) ?? '';
}
