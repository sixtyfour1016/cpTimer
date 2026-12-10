/**
 * Timing from moves: the virtual cube (keyboard) or a Bluetooth smart cube.
 * The pure reducer in @cube/timer decides phases; this component feeds it
 * moves, mirrors the cube on a <twisty-player>, and shows the guide, the
 * inspection countdown and the running time.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Move } from '@cube/contracts';
import { formatAlg, formatMove, parseAlg } from '@cube/engine';
import {
  calloutsBetween,
  formatMs,
  initialCubeInput,
  stepCubeInput,
  type CubeFinished,
  type CubeInputEvent,
  type InspectionRules,
  type MoveSource,
} from '@cube/timer';
import { KEY_GUIDE, keyToMove } from './virtualKeys.js';
import { isTyping } from '../hooks/useTimer.js';
import type { TwistyPlayer } from 'cubing/twisty';

export type CubeMode = Extract<MoveSource, 'virtual' | 'smartcube'>;

interface Props {
  mode: CubeMode;
  scramble: string | null;
  inspection: InspectionRules | null;
  decimals: 2 | 3;
  /** Stops listening to the keyboard, e.g. while a dialog is open. */
  disabled: boolean;
  onFinish: (finished: CubeFinished, source: CubeMode) => void;
  onCallout: (ms: number) => void;
  onFocusChange: (focused: boolean) => void;
}

type Connection =
  | { status: 'disconnected' }
  | { status: 'connecting' }
  | { status: 'connected'; name: string; disconnect: () => void }
  | { status: 'error'; message: string };

export function CubeTimer({
  mode,
  scramble,
  inspection,
  decimals,
  disabled,
  onFinish,
  onCallout,
  onFocusChange,
}: Props) {
  const [state, setState] = useState(initialCubeInput);
  const [now, setNow] = useState(() => performance.now());
  const [last, setLast] = useState<number | null>(null);
  const [connection, setConnection] = useState<Connection>({ status: 'disconnected' });
  const stateRef = useRef(state);
  const latest = useRef({ inspection, onFinish, onCallout, mode });
  latest.current = { inspection, onFinish, onCallout, mode };
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<TwistyPlayer | null>(null);
  const scrambleRef = useRef(scramble);
  scrambleRef.current = scramble;

  const dispatch = useCallback((event: CubeInputEvent) => {
    const { state: next, finished } = stepCubeInput(stateRef.current, event, { inspection: latest.current.inspection });
    stateRef.current = next;
    setState(next);
    setNow(event.atMs);
    if (finished) {
      setLast(finished.result.timeMs);
      latest.current.onFinish(finished, latest.current.mode);
    }
  }, []);

  const turn = useCallback(
    (move: Move, atMs: number) => {
      const before = stateRef.current.cube;
      dispatch({ type: 'move', move, atMs });
      // Mirror only turns the reducer applied (it ignores turns while waiting to inspect).
      if (stateRef.current.cube !== before) player.current?.experimentalAddMove(formatMove(move));
    },
    [dispatch],
  );

  // The 3D cube, created once per mode.
  useEffect(() => {
    let cancelled = false;
    void import('cubing/twisty').then(({ TwistyPlayer }) => {
      if (cancelled || !host.current) return;
      const p = new TwistyPlayer({
        puzzle: '3x3x3',
        background: 'none',
        controlPanel: 'none',
        hintFacelets: 'floating',
        tempoScale: 4,
      });
      p.style.width = '100%';
      p.style.height = '100%';
      host.current.replaceChildren(p);
      player.current = p;
      // The virtual cube shows the scramble; a smart cube starts solved and is mirrored turn by turn.
      if (latest.current.mode === 'virtual') p.experimentalSetupAlg = scrambleRef.current ?? '';
    });
    return () => {
      cancelled = true;
      player.current = null;
      host.current?.replaceChildren();
    };
  }, [mode]);

  // A new scramble: the virtual cube scrambles itself; a smart cube is guided.
  useEffect(() => {
    if (!scramble) return;
    if (mode === 'virtual' && player.current) {
      player.current.experimentalSetupAlg = scramble;
      player.current.alg = '';
    }
    dispatch({ type: 'scramble', scramble, applied: mode === 'virtual', atMs: performance.now() });
  }, [scramble, mode, dispatch]);

  // Keyboard turns for the virtual cube; Escape re-scrambles it.
  useEffect(() => {
    if (mode !== 'virtual' || disabled) return;
    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (isTyping(e.target)) return;
      // A focused button or menu lets go, so the key turns the cube instead of pressing it.
      const release = () => e.target instanceof HTMLElement && e.target !== document.body && e.target.blur();
      if (e.key === ' ') {
        e.preventDefault();
        release();
        dispatch({ type: 'startInspection', atMs: e.timeStamp });
        return;
      }
      if (e.key === 'Escape' && scrambleRef.current) {
        if (player.current) player.current.alg = '';
        dispatch({ type: 'scramble', scramble: scrambleRef.current, applied: true, atMs: e.timeStamp });
        return;
      }
      const move = keyToMove(e.key);
      if (!move) return;
      e.preventDefault();
      release();
      turn(move, e.timeStamp);
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, [mode, disabled, dispatch, turn]);

  // Redraw while inspecting or solving, announcing inspection callouts.
  const phase = state.phase;
  useEffect(() => {
    onFocusChange(phase === 'solving');
    if (phase !== 'solving' && phase !== 'ready') return;
    let frame = 0;
    let prev = performance.now() - (stateRef.current.inspectionStartMs ?? performance.now());
    const tick = (t: number) => {
      setNow(t);
      const s = stateRef.current;
      if (s.phase === 'ready' && s.inspectionStartMs !== null && latest.current.inspection) {
        const elapsed = t - s.inspectionStartMs;
        calloutsBetween(prev, elapsed, latest.current.inspection).forEach((c) => latest.current.onCallout(c));
        prev = elapsed;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, onFocusChange]);

  // Disconnect a smart cube when leaving smart-cube mode.
  useEffect(() => () => (connection.status === 'connected' ? connection.disconnect() : undefined), [connection]);

  const connect = async () => {
    if (!('bluetooth' in navigator)) {
      setConnection({ status: 'error', message: 'Bluetooth needs Chrome or Edge on a computer or Android.' });
      return;
    }
    setConnection({ status: 'connecting' });
    try {
      const { connectSmartPuzzle } = await import('cubing/bluetooth');
      const puzzle = await connectSmartPuzzle();
      puzzle.addAlgLeafListener((e) => {
        // Event receipt time: smart cube clocks are not in the page's time base.
        const at = performance.now();
        for (const move of parseAlg(e.latestAlgLeaf.toString())) turn(move, at);
      });
      if (player.current) {
        player.current.experimentalSetupAlg = '';
        player.current.alg = '';
      }
      dispatch({ type: 'resetToSolved', atMs: performance.now() });
      setConnection({
        status: 'connected',
        name: puzzle.name() ?? 'Smart cube',
        disconnect: () => puzzle.disconnect(),
      });
    } catch (e) {
      setConnection({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const markSolved = () => {
    if (player.current) {
      player.current.experimentalSetupAlg = '';
      player.current.alg = '';
    }
    dispatch({ type: 'resetToSolved', atMs: performance.now() });
  };

  const needsConnection = mode === 'smartcube' && connection.status !== 'connected';
  const inspectionLeft =
    phase === 'ready' && state.inspectionStartMs !== null && inspection
      ? inspection.limitMs - (now - state.inspectionStartMs)
      : null;

  let digits: string;
  if (phase === 'solving' && state.startMs !== null) digits = formatMs(now - state.startMs, { decimals });
  else if (inspectionLeft !== null)
    digits = inspectionLeft > 0 ? String(Math.ceil(inspectionLeft / 1000)) : inspectionLeft > -2000 ? '+2' : 'DNF';
  else digits = formatMs(last ?? 0, { decimals });

  return (
    <div className={`cube-timer phase-${phase}`}>
      <div className="cube-view" ref={host} role="img" aria-label="Cube" />

      <div className="cube-readout">
        <span
          className={`timer-digits small tone-${phase === 'ready' && inspectionLeft !== null ? 'inspecting' : 'idle'}`}
        >
          {digits}
        </span>

        {needsConnection ? (
          <div className="cube-connect">
            <button
              type="button"
              className="primary"
              onClick={() => void connect()}
              disabled={connection.status === 'connecting'}
            >
              {connection.status === 'connecting' ? 'Connecting…' : 'Connect smart cube'}
            </button>
            <p className="timer-hint">
              {connection.status === 'error'
                ? connection.message
                : 'GAN, GoCube, Giiker and others via Bluetooth. Start with the cube solved.'}
            </p>
          </div>
        ) : (
          <Status phase={phase} remaining={state.remaining} mode={mode} />
        )}

        {mode === 'smartcube' && connection.status === 'connected' && (
          <p className="cube-device muted">
            {connection.name} ·{' '}
            <button type="button" className="link" onClick={markSolved}>
              Cube is solved
            </button>
          </p>
        )}
      </div>

      {mode === 'virtual' && phase !== 'solving' && (
        <details className="key-guide">
          <summary>Keys</summary>
          <dl>
            {KEY_GUIDE.map(([keys, moves]) => (
              <div key={keys}>
                <dt>{keys}</dt>
                <dd>{moves}</dd>
              </div>
            ))}
          </dl>
          <p className="muted">Esc re-scrambles.</p>
        </details>
      )}
    </div>
  );
}

function Status({ phase, remaining, mode }: { phase: string; remaining: Move[]; mode: CubeMode }) {
  switch (phase) {
    case 'scrambling': {
      const [next, ...rest] = remaining;
      return (
        <p className="scramble-guide">
          <span className="muted">Scramble: </span>
          {next && <strong className="next-move">{formatMove(next)}</strong>} {formatAlg(rest)}
        </p>
      );
    }
    case 'scrambled':
      return <p className="timer-hint">Press Space to start inspection.</p>;
    case 'ready':
      return <p className="timer-hint">Inspect, then start solving: the timer starts on your first turn.</p>;
    case 'solving':
      return <p className="timer-hint">&nbsp;</p>;
    default:
      return (
        <p className="timer-hint">
          {mode === 'virtual' ? 'Turn with the keyboard to start.' : 'Waiting for the next scramble.'}
        </p>
      );
  }
}
