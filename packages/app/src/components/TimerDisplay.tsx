import type { CSSProperties } from 'react';
import {
  elapsedMs,
  formatMs,
  formatResult,
  isReady,
  type Result,
  type TimerConfig,
  type TimerState,
} from '@cube/timer';
import type { RunningMode, TimerOptions } from '../layout/panel-options.js';
import { FONTS } from '../theme/themes.js';

interface Props {
  state: TimerState;
  now: number;
  config: TimerConfig;
  last: Result | null;
  decimals: 2 | 3;
  options: TimerOptions;
  /** The times list's averages at the latest solve, shown under the clock (csTimer's average label). */
  averages: ReadonlyArray<{ label: string; value: number }>;
  /** Latest minus previous effective time, in ms; null when there is no previous solve or either is a DNF. */
  diffMs: number | null;
}

/** The big number: last result, inspection countdown, or the running time; with csTimer's labels under it. */
export function TimerDisplay({ state, now, config, last, decimals, options, averages, diffMs }: Props) {
  const ready = isReady(state, now, config);
  const tone = state.phase === 'holding' ? (ready ? 'ready' : 'holding') : state.phase;
  const idle = state.phase === 'idle';
  const font = options.font === 'theme' ? undefined : FONTS.find((f) => f.id === options.font);
  const style = {
    '--timer-panel-scale': options.size,
    ...(font && { '--font-timer': font.stack }),
    ...(font?.weight && { '--font-timer-weight': font.weight }),
  } as CSSProperties;
  const shown = text(state, now, config, last, options.running, decimals);
  return (
    <div className={`timer-display tone-${tone}`} style={style} data-digits-only={font?.digitsOnly || undefined}>
      <span className="timer-digits">{options.smallDecimals ? <SmallDecimals text={shown} /> : shown}</span>
      {idle && last && options.showDiff !== 'none' && diffMs !== null && (
        <span className={`timer-diff diff-${options.showDiff} ${diffMs > 0 ? 'slower' : diffMs < 0 ? 'faster' : ''}`}>
          ({diffMs > 0 ? '+' : diffMs < 0 ? '-' : ''}
          {formatMs(Math.abs(diffMs), { decimals })})
        </span>
      )}
      {options.showHint && <span className="timer-hint">{hint(state, ready, config)}</span>}
      {idle && options.showAverages && averages.length > 0 && (
        <span className="timer-averages">
          {averages.map((a) => (
            <span key={a.label}>
              {a.label}: {formatMs(a.value, { decimals, mode: 'round' })}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

/** csTimer's smallADP: the digits after the decimal point drawn smaller. */
function SmallDecimals({ text }: { text: string }) {
  const m = /^(.*\d)(\.\d+)(.*)$/.exec(text);
  if (!m) return <>{text}</>;
  return (
    <>
      {m[1]}
      <span className="timer-decimals">{m[2]}</span>
      {m[3]}
    </>
  );
}

function text(
  state: TimerState,
  now: number,
  config: TimerConfig,
  last: Result | null,
  running: RunningMode,
  decimals: 2 | 3,
): string {
  // The rAF timestamp can precede the key event that started the timer, so clamp.
  const raw = elapsedMs(state, now);
  const elapsed = raw === null ? null : Math.max(0, raw);
  switch (state.phase) {
    case 'idle':
      return last ? formatResult(last, { decimals }) : formatMs(0, { decimals });
    case 'running':
      return runningText(elapsed ?? 0, running, decimals);
    case 'inspecting':
    case 'holding':
      if (elapsed === null || !config.inspection) return formatMs(0, { decimals });
      return inspectionText(elapsed, config.inspection.limitMs, config.inspection.dnfAfterMs);
  }
}

export function runningText(elapsed: number, running: RunningMode, decimals: 2 | 3): string {
  switch (running) {
    case 'full':
      return formatMs(elapsed, { decimals });
    case 'tenths':
      // Truncate to the tenth below, so the clock never shows a tenth that has not passed yet.
      return formatMs(Math.floor(elapsed / 100) * 100, { decimals: 1 });
    case 'seconds':
      return formatMs(elapsed, { decimals: 0 });
    case 'label':
      return 'solve';
    case 'hidden':
      return ' ';
  }
}

function inspectionText(elapsed: number, limitMs: number, dnfAfterMs: number): string {
  if (elapsed >= dnfAfterMs) return 'DNF';
  if (elapsed >= limitMs) return '+2';
  return String(Math.ceil((limitMs - elapsed) / 1000));
}

function hint(state: TimerState, ready: boolean, config: TimerConfig): string {
  switch (state.phase) {
    case 'idle':
      return config.inspection ? 'Space or tap to inspect' : 'Hold space, release to start';
    case 'inspecting':
      return 'Hold to get ready';
    case 'holding':
      return ready ? 'Release to start' : 'Keep holding…';
    case 'running':
      return '';
  }
}
