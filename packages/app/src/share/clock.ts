import type { VideoMarkers } from '../camera/recording.js';
import { SHORTS_REPLAY_SPEED,type VideoExportOptions } from './options.js';
export const timerToVideo = (ms: number, markers: VideoMarkers): number => ms + markers.startMs;
export const videoToTimer = (ms: number, markers: VideoMarkers): number => ms - markers.startMs;
export interface Timeline {
  startMs:number;endMs:number;fps:number;clipFrames:number;totalFrames:number;
  normalFrames:number;replayFrames:number;replayStartMs:number;replayEndMs:number;
}
/** pickupMs, when supplied, is on the video clock (SolveRecord.events convention). */
export function buildTimeline(markers: VideoMarkers, options: VideoExportOptions, fps: number, pickupMs?: number): Timeline {
  if (![markers.startMs, markers.stopMs, markers.durationMs, fps].every(Number.isFinite) || fps <= 0 || markers.durationMs <= 0 || markers.stopMs < markers.startMs) throw new Error('Invalid recording markers');
  const endMs = Math.min(markers.durationMs, markers.stopMs + 1000);
  const startMs = Math.max(0, Math.min(endMs - 1000 / fps, options.startAt === 'inspection' ? markers.inspectionStartMs ?? 0 : (pickupMs ?? markers.startMs) - 1000));
  const normalFrames=Math.max(1,Math.ceil((endMs-startMs)*fps/1000));
  const replayStartMs=Math.max(startMs,Math.min(endMs,markers.startMs-150));
  const replayEndMs=Math.min(endMs,markers.stopMs+200);
  const replayFrames=options.format==='shorts'&&options.slowReplay&&markers.stopMs>markers.startMs
    ?Math.max(0,Math.ceil((replayEndMs-replayStartMs)*fps/(1000*SHORTS_REPLAY_SPEED))):0;
  const clipFrames=normalFrames+replayFrames;
  return {startMs,endMs,fps,normalFrames,replayFrames,replayStartMs,replayEndMs,clipFrames,totalFrames:clipFrames+(options.endCard?3*fps:0)};
}
export function frameAt(t: Timeline, index: number) {
  const i = Math.max(0, Math.min(t.totalFrames - 1, index));
  const replay=i>=t.normalFrames&&i<t.clipFrames;
  const sourceIndex=Math.min(i,t.clipFrames-1);
  const videoMs=sourceIndex>=t.normalFrames
    ?t.replayStartMs+(sourceIndex-t.normalFrames)*1000*SHORTS_REPLAY_SPEED/t.fps
    :t.startMs+sourceIndex*1000/t.fps;
  return {videoMs,outputMs:i*1000/t.fps,endCard:i>=t.clipFrames,replay};
}

/** Optional archive metadata already uses the video clock. Current timer rows lack it. */
export function pickupVideoMs(value:unknown):number|undefined {
  const events=(value as {events?:{pickupMs?:unknown}}|null)?.events;
  return typeof events?.pickupMs==='number'&&Number.isFinite(events.pickupMs)?events.pickupMs:undefined;
}
