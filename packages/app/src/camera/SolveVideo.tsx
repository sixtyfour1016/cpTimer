/**
 * Watching a solve back: the clip with the solve clock drawn over it,
 * play/pause, frame stepping (, and .), speeds from 0.1x to 2x, and a
 * scrubber marked with inspection, start, each step and stop.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatMs } from '@cube/timer';
import type { VideoRow } from '../data/db.js';

interface Props {
  video: VideoRow;
  /** Step ends in ms from the timer start (from the reconstruction), for markers. */
  splits?: readonly { label: string; atMs: number }[];
  decimals: 2 | 3;
}

const SPEEDS = [0.1, 0.25, 0.5, 1, 2] as const;
const FRAME_MS = 1000 / 30;

export function SolveVideo({ video, splits = [], decimals }: Props) {
  const el = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(1);
  const m = video.markers;
  const duration = m.durationMs;

  useEffect(() => {
    const u = URL.createObjectURL(video.blob);
    setUrl(u);
    setT(0);
    setPlaying(false);
    return () => URL.revokeObjectURL(u);
  }, [video.blob]);

  // Track the playhead every frame while playing.
  useEffect(() => {
    const v = el.current;
    if (!v || !playing) return;
    let frame = 0;
    const tick = () => {
      setT(v.currentTime * 1000);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => {
    if (el.current) el.current.playbackRate = speed;
  }, [speed, url]);

  const seek = useCallback(
    (ms: number) => {
      const v = el.current;
      if (!v) return;
      const to = Math.min(Math.max(0, ms), duration);
      v.currentTime = to / 1000;
      setT(to);
    },
    [duration],
  );

  const toggle = () => {
    const v = el.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime * 1000 >= duration - 50) v.currentTime = 0;
      void v.play();
    } else v.pause();
  };

  const step = (frames: number) => {
    el.current?.pause();
    seek(t + frames * FRAME_MS);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === ',' || e.key === '.') {
      e.preventDefault();
      step(e.key === ',' ? -1 : 1);
    }
  };

  // MediaRecorder WebM has no duration: seek far once so the browser indexes it, then back.
  const onLoaded = () => {
    const v = el.current;
    if (v && !Number.isFinite(v.duration)) {
      v.currentTime = 1e6;
      v.addEventListener('durationchange', () => (v.currentTime = 0), { once: true });
    }
  };

  const solveMs = Math.min(Math.max(0, t - m.startMs), m.stopMs - m.startMs);
  const phase =
    t < m.startMs ? (m.inspectionStartMs !== null && t >= m.inspectionStartMs ? 'Inspection' : 'Before') : t <= m.stopMs ? 'Solving' : 'Stopped';
  const pct = (ms: number) => `${(Math.min(Math.max(ms, 0), duration) / duration) * 100}%`;
  const marks = [
    ...(m.inspectionStartMs !== null ? [{ label: 'Inspection', at: m.inspectionStartMs, kind: 'inspect' }] : []),
    { label: 'Start', at: m.startMs, kind: 'start' },
    ...splits.map((s) => ({ label: s.label, at: m.startMs + s.atMs, kind: 'split' })),
    { label: 'Stop', at: m.stopMs, kind: 'stop' },
  ];

  return (
    <div className="solve-video" onKeyDown={onKey}>
      <div className="video-frame">
        {url && (
          <video
            ref={el}
            src={url}
            playsInline
            preload="auto"
            onLoadedMetadata={onLoaded}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onSeeked={() => el.current && setT(el.current.currentTime * 1000)}
            onClick={toggle}
          />
        )}
        <div className={`video-clock phase-${phase.toLowerCase()}`} aria-hidden="true">
          <span>{formatMs(solveMs, { decimals })}</span>
          <small>{phase}</small>
        </div>
      </div>

      <div className="video-scrub">
        <input
          type="range"
          min={0}
          max={duration}
          step={1}
          value={Math.min(t, duration)}
          aria-label="Position"
          onChange={(e) => {
            el.current?.pause();
            seek(Number(e.target.value));
          }}
        />
        <div className="video-marks" aria-hidden="true">
          {marks.map((mk) => (
            <button
              key={`${mk.kind}-${mk.label}-${mk.at}`}
              type="button"
              tabIndex={-1}
              className={`video-mark mark-${mk.kind}`}
              style={{ left: pct(mk.at) }}
              title={mk.label}
              onClick={() => seek(mk.at)}
            />
          ))}
        </div>
      </div>

      <div className="video-controls">
        <button type="button" className="icon-button" aria-label="Previous frame" title="Previous frame (,)" onClick={() => step(-1)}>
          ‹
        </button>
        <button type="button" className="primary" onClick={toggle}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" className="icon-button" aria-label="Next frame" title="Next frame (.)" onClick={() => step(1)}>
          ›
        </button>
        <button type="button" className="ghost" onClick={() => seek(m.startMs - 300)}>
          To start
        </button>
        <div className="segmented" role="radiogroup" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={speed === s} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
