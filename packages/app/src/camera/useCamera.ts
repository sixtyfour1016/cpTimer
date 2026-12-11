/**
 * The camera stream and the solve recorder.
 *
 * useCamera opens the chosen camera while `enabled` and closes it otherwise
 * (so the camera light is only on when the feature is in use).
 * useSolveRecorder records the stream with MediaRecorder: the timer tells it
 * when to start, discard or finish, and a finished clip is saved with its
 * solve and the timer markers.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FinishedSolve } from '@cube/timer';
import { db } from '../data/db.js';
import { markersFor, pickMimeType, TAIL_MS } from './recording.js';

export interface Camera {
  stream: MediaStream | null;
  error: string | null;
  devices: MediaDeviceInfo[];
  /** True only during a mute grace period; a recovered track becomes Ready again. */
  muted: boolean;
  /** Report a live track which has stopped delivering video frames. */
  markUnavailable: (reason: string, expectedStream?: MediaStream) => void;
  /** Try to open the camera again (after closing the app that held it). */
  retry: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MUTE_GRACE_MS = 2000;

/** A plain sentence for a getUserMedia failure. */
export function cameraErrorMessage(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  switch (name) {
    case 'NotAllowedError':
      return 'Camera permission was refused. Allow it in the address bar, then try again.';
    case 'NotFoundError':
      return 'No camera found.';
    case 'OverconstrainedError':
      return 'The chosen camera is not connected. Pick another camera.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera is in use by another app (OBS, a video call or another tab). Close it there, then try again.';
    default:
      return `Camera unavailable: ${e instanceof Error ? e.message : String(e)}`;
  }
}

/** A missing or denied microphone must not take away the camera. */
export async function openCameraWithAudio(video: MediaTrackConstraints): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true, video });
  } catch {
    return navigator.mediaDevices.getUserMedia({ audio: false, video });
  }
}

async function open(deviceId: string | null): Promise<MediaStream> {
  const video: MediaTrackConstraints = {
    ...(deviceId && { deviceId: { exact: deviceId } }),
    width: { ideal: 1280 },
    height: { ideal: 720 },
    frameRate: { ideal: 60 },
  };
  try {
    return await openCameraWithAudio(video);
  } catch (e) {
    // A camera just released (React dev double-mount, a tab closing) can take a moment to free up.
    if (!(e instanceof DOMException && (e.name === 'NotReadableError' || e.name === 'AbortError'))) throw e;
    await sleep(500);
    return openCameraWithAudio(video);
  }
}

export function useCamera(enabled: boolean, deviceId: string | null): Camera {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [muted, setMuted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const unavailableRef = useRef<(reason: string) => void>(() => {});
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!enabled) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot use a camera here (it needs HTTPS or localhost).');
      return;
    }
    let cancelled = false;
    let opened: MediaStream | null = null;
    let unavailable = false;
    let muteTimer = 0;
    const trackListeners: Array<{ track: MediaStreamTrack; type: 'mute' | 'unmute' | 'ended'; listener: EventListener }> = [];
    // Labels are only available once permission is granted; list cameras either way,
    // so a busy one can be swapped for another.
    const listDevices = async () => {
      try {
        const all = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setDevices(all.filter((d) => d.kind === 'videoinput'));
      } catch { /* A denied or unavailable device enumeration must not hide the camera error. */ }
    };
    const detachTrackListeners = () => {
      window.clearTimeout(muteTimer);
      trackListeners.forEach(({ track, type, listener }) => track.removeEventListener(type, listener));
      trackListeners.length = 0;
    };
    const markUnavailable = (reason: string) => {
      if (cancelled || unavailable) return;
      unavailable = true;
      detachTrackListeners();
      setMuted(false);
      setError(reason);
      setStream(null);
      if (streamRef.current === opened) streamRef.current = null;
      opened?.getTracks().forEach((track) => track.stop());
    };
    unavailableRef.current = markUnavailable;
    const onDeviceChange = () => { void listDevices(); };
    navigator.mediaDevices.addEventListener?.('devicechange', onDeviceChange);
    setError(null);
    setMuted(false);
    void listDevices();
    open(deviceId)
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        opened = s;
        streamRef.current = s;
        setStream(s);
        const videoTrack = s.getVideoTracks()[0];
        if (!videoTrack) return markUnavailable('No camera video track was opened. Choose another camera or use default camera.');
        const ended = () => markUnavailable('Camera disconnected. Choose another camera or use default camera. The timer continues; this solve will not be recorded.');
        const mutedTrack = () => {
          setMuted(true);
          window.clearTimeout(muteTimer);
          muteTimer = window.setTimeout(() => markUnavailable('Camera stayed paused and stopped sending video. Choose another camera or use default camera. The timer continues; this solve will not be recorded.'), MUTE_GRACE_MS);
        };
        const unmutedTrack = () => {
          window.clearTimeout(muteTimer);
          setMuted(false);
        };
        for (const [type, listener] of [['ended', ended], ['mute', mutedTrack], ['unmute', unmutedTrack]] as const) {
          videoTrack.addEventListener(type, listener);
          trackListeners.push({ track: videoTrack, type, listener });
        }
        if (videoTrack.readyState === 'ended') ended();
        return listDevices();
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(cameraErrorMessage(e));
        void listDevices();
      });
    return () => {
      cancelled = true;
      detachTrackListeners();
      navigator.mediaDevices.removeEventListener?.('devicechange', onDeviceChange);
      if (unavailableRef.current === markUnavailable) unavailableRef.current = () => {};
      if (streamRef.current === opened) streamRef.current = null;
      opened?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
  }, [enabled, deviceId, attempt]);

  const markUnavailable = useCallback((reason: string, expectedStream?: MediaStream) => {
    if (expectedStream && streamRef.current !== expectedStream) return;
    unavailableRef.current(reason);
  }, []);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { stream: enabled ? stream : null, error: enabled ? error : null, devices, muted: enabled && muted, markUnavailable, retry };
}

interface Take {
  recorder: MediaRecorder;
  chunks: Blob[];
  /** performance.now() when the recorder actually started. */
  startMs: number;
}

export interface SolveRecorder {
  recording: boolean;
  isRecording: () => boolean;
  start: () => void;
  discard: () => void;
  /** Keeps recording for TAIL_MS, then saves the clip for this solve. Resolves true once it is saved. */
  finish: (solveId: string, finished: FinishedSolve) => Promise<boolean>;
}

export function useSolveRecorder(stream: MediaStream | null): SolveRecorder {
  const take = useRef<Take | null>(null);
  const [recording, setRecording] = useState(false);

  const discard = useCallback(() => {
    const t = take.current;
    take.current = null;
    if (t && t.recorder.state !== 'inactive') {
      t.recorder.onstop = null;
      t.recorder.stop();
    }
    setRecording(false);
  }, []);

  const start = useCallback(() => {
    if (!stream || take.current || typeof MediaRecorder === 'undefined') return;
    const mime = pickMimeType((m) => MediaRecorder.isTypeSupported(m), stream.getAudioTracks().length > 0);
    const recorder = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), videoBitsPerSecond: 5_000_000 });
    const t: Take = { recorder, chunks: [], startMs: performance.now() };
    recorder.ondataavailable = (e) => e.data.size && t.chunks.push(e.data);
    recorder.onstart = () => (t.startMs = performance.now());
    recorder.start(250);
    take.current = t;
    setRecording(true);
  }, [stream]);

  const finish = useCallback((solveId: string, finished: FinishedSolve) => {
    const t = take.current;
    if (!t) return Promise.resolve(false);
    take.current = null;
    const markers = markersFor(t.startMs, finished);
    return new Promise<boolean>((resolve) => {
      window.setTimeout(() => {
        t.recorder.onstop = () => {
          const mime = t.recorder.mimeType || t.chunks[0]?.type || 'video/webm';
          db.videos.put({ solveId, blob: new Blob(t.chunks, { type: mime }), mime, markers, createdAt: Date.now() }).then(() => resolve(true), () => resolve(false));
          setRecording(false);
        };
        if (t.recorder.state !== 'inactive') t.recorder.stop();
        else resolve(false);
      }, TAIL_MS);
    });
  }, []);

  // A camera switched off mid-attempt: drop the take.
  useEffect(() => {
    if (!stream) discard();
  }, [stream, discard]);

  const isRecording = useCallback(() => take.current !== null, []);
  return useMemo(() => ({ recording, isRecording, start, discard, finish }), [recording, isRecording, start, discard, finish]);
}
