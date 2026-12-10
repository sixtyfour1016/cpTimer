/**
 * Drilling cases. Two modes:
 * - Virtual cube: the case is set up on a 3D cube; recognition runs to your
 *   first turn, execution to the step being solved, and your moves are kept.
 * - Flashcards: for a real cube. The case is shown; Space when you know it
 *   (recognition), execute it on your cube, Space when done (execution).
 * Weak cases come up more often.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyMoves, formatAlg, formatMove, parseAlg, reframe, solvedState } from '@cube/engine';
import {
  drillSetup,
  nextCase,
  outerTurns,
  rng,
  startDrill,
  stepDrill,
  type CaseDef,
  type CaseRecord,
  type DrillResult,
  type DrillState,
  type SheetEntry,
} from '@cube/trainer';
import type { TwistyPlayer } from 'cubing/twisty';
import type { Move } from '@cube/contracts';
import { keyToMove } from '../cube/virtualKeys.js';
import { CaseDiagram } from './CaseDiagram.js';
import { caseTitle } from './CaseDetail.js';

export type DrillMode = 'virtual' | 'flash';

interface Props {
  pool: readonly CaseDef[];
  weight: (c: CaseDef) => number;
  sheet: ReadonlyMap<string, SheetEntry>;
  mode: DrillMode;
  onMode: (m: DrillMode) => void;
  onRecord: (r: Omit<CaseRecord, 'source'>) => void;
  onMissed: (c: CaseDef) => void;
  onExit: () => void;
}

interface Round {
  def: CaseDef;
  setup: string;
  shownMs: number;
}

type Flash = { phase: 'looking' } | { phase: 'executing'; recognisedMs: number } | { phase: 'done'; result: Timing };
interface Timing {
  recognitionMs: number;
  executionMs: number;
}

const s2 = (ms: number) => (ms / 1000).toFixed(2);

export function DrillPanel({ pool, weight, sheet, mode, onMode, onRecord, onMissed, onExit }: Props) {
  const random = useMemo(() => rng(Date.now() & 0xffff), []);
  const [round, setRound] = useState<Round | null>(null);
  const [drill, setDrill] = useState<DrillState | null>(null);
  const [result, setResult] = useState<DrillResult | null>(null);
  const [flash, setFlash] = useState<Flash>({ phase: 'looking' });
  const flashRef = useRef<Flash>(flash);
  const setFlashBoth = useCallback((f: Flash) => {
    flashRef.current = f;
    setFlash(f);
  }, []);
  const [count, setCount] = useState(0);
  const drillRef = useRef<DrillState | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<TwistyPlayer | null>(null);
  const latest = useRef({ pool, weight, sheet, round, onRecord });
  latest.current = { pool, weight, sheet, round, onRecord };

  const next = useCallback(() => {
    const { pool, weight, sheet, round } = latest.current;
    const def = nextCase(pool, weight, random, round?.def.id);
    if (!def) return;
    const setup = drillSetup(def, random, sheet.get(def.id)?.alg ?? def.alg);
    const shownMs = performance.now();
    setRound({ def, setup, shownMs });
    const d = startDrill(def.set, setup, shownMs);
    drillRef.current = d;
    setDrill(d);
    setResult(null);
    setFlashBoth({ phase: 'looking' });
    if (player.current) {
      player.current.experimentalSetupAlg = setup;
      player.current.alg = '';
    }
  }, [random, setFlashBoth]);

  // Start, and deal a fresh case when the pool or the mode changes (timing starts when a case is shown).
  const poolKey = pool.map((c) => c.id).join();
  useEffect(() => next(), [poolKey, mode, next]);

  // The 3D cube for virtual mode.
  useEffect(() => {
    if (mode !== 'virtual') return;
    let cancelled = false;
    void import('cubing/twisty').then(({ TwistyPlayer }) => {
      if (cancelled || !host.current) return;
      const p = new TwistyPlayer({
        puzzle: '3x3x3',
        background: 'none',
        controlPanel: 'none',
        hintFacelets: 'none',
        tempoScale: 4,
        experimentalSetupAlg: latest.current.round?.setup ?? '',
      });
      p.style.width = '100%';
      p.style.height = '100%';
      host.current.replaceChildren(p);
      player.current = p;
    });
    return () => {
      cancelled = true;
      player.current = null;
      host.current?.replaceChildren();
    };
  }, [mode]);

  const record = useCallback((def: CaseDef, t: Timing, moves: string, moveCount: number) => {
    latest.current.onRecord({
      caseId: def.id,
      set: def.set,
      ...t,
      moveCount,
      alg: moves,
      twoLook: false,
      at: Date.now(),
    });
    setCount((n) => n + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable], dialog'))
        return;
      const round = latest.current.round;
      if (!round) return;
      if (e.key === 'Escape') return onExit();
      if (mode === 'flash') {
        if (e.key !== ' ') return;
        e.preventDefault();
        const f = flashRef.current;
        if (f.phase === 'looking') setFlashBoth({ phase: 'executing', recognisedMs: e.timeStamp });
        else if (f.phase === 'executing') {
          const t = {
            recognitionMs: f.recognisedMs - round.shownMs,
            executionMs: e.timeStamp - f.recognisedMs,
          };
          record(round.def, t, '', 0);
          setFlashBoth({ phase: 'done', result: t });
        } else next();
        return;
      }
      const d = drillRef.current;
      if (!d) return;
      if (d.phase === 'done') {
        if (e.key === ' ') {
          e.preventDefault();
          next();
        }
        return;
      }
      const move = keyToMove(e.key);
      if (!move) return;
      e.preventDefault();
      player.current?.experimentalAddMove(formatMove(move));
      const step = stepDrill(d, move, e.timeStamp);
      drillRef.current = step.state;
      setDrill(step.state);
      if (step.result) {
        setResult(step.result);
        const turns = step.result.moves.map((m) => m.move);
        const core = trimSetup(turns);
        record(round.def, step.result, formatAlg(core), outerTurns(core));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, next, record, onExit, setFlashBoth]);

  if (!round) return <p className="muted">No cases to drill.</p>;
  const mine = sheet.get(round.def.id)?.alg ?? round.def.alg;
  const revealed = mode === 'virtual' ? result !== null : flash.phase !== 'looking';
  // The flashcard shows the case as set up (random AUF and last-layer pattern), white cross down.
  const shown = reframe(applyMoves(solvedState(), parseAlg(round.setup)), {
    D: 'U',
    F: 'F',
  })!;

  return (
    <div className="drill">
      <div className="drill-bar">
        <div className="segmented" role="radiogroup" aria-label="Drill mode">
          {(
            [
              ['virtual', 'Virtual cube'],
              ['flash', 'Flashcards (real cube)'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => onMode(m)}>
              {label}
            </button>
          ))}
        </div>
        <span className="muted">
          {count} drilled · {pool.length} case{pool.length === 1 ? '' : 's'} in this drill
        </span>
        <button type="button" onClick={onExit}>
          Done
        </button>
      </div>

      <div className="drill-stage">
        {mode === 'virtual' ? (
          <div className="drill-cube" ref={host} role="img" aria-label="Case on the cube" />
        ) : (
          <div className="drill-card">
            <CaseDiagram def={round.def} state={shown} size={220} />
          </div>
        )}

        <div className="drill-side">
          <p className="drill-kicker">Case</p>
          <h2 className={revealed ? '' : 'hidden-name'}>{revealed ? caseTitle(round.def) : '?'}</h2>
          {revealed && (
            <p className="drill-alg">
              <span className="muted">Your alg</span>
              <code className="alg-moves">
                {mine
                  .split(/\s+/)
                  .filter(Boolean)
                  .map((m, i) => (
                    <span key={i} className="alg-move">
                      {m}
                    </span>
                  ))}
              </code>
            </p>
          )}

          {mode === 'virtual' && result && (
            <dl className="case-numbers">
              <div>
                <dt>Recognition (s)</dt>
                <dd>{s2(result.recognitionMs)}</dd>
              </div>
              <div>
                <dt>Execution (s)</dt>
                <dd>{s2(result.executionMs)}</dd>
              </div>
              <div>
                <dt>Moves</dt>
                <dd>{outerTurns(result.moves.map((m) => m.move))}</dd>
              </div>
            </dl>
          )}
          {mode === 'flash' && flash.phase === 'done' && (
            <dl className="case-numbers">
              <div>
                <dt>Recognition (s)</dt>
                <dd>{s2(flash.result.recognitionMs)}</dd>
              </div>
              <div>
                <dt>Execution (s)</dt>
                <dd>{s2(flash.result.executionMs)}</dd>
              </div>
            </dl>
          )}

          <p className="drill-hint">
            {mode === 'virtual'
              ? result
                ? 'Space for the next case.'
                : drill?.phase === 'solving'
                  ? 'Solving…'
                  : 'Recognise it, then solve it with the keyboard. Esc to stop.'
              : flash.phase === 'looking'
                ? 'Space as soon as you know the case.'
                : flash.phase === 'executing'
                  ? 'Do it on your cube, then Space.'
                  : 'Space for the next case.'}
          </p>

          {revealed && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                onMissed(round.def);
                next();
              }}
            >
              I didn’t know this one
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Drops leading U turns and rotations: they line the case up. */
function trimSetup(moves: readonly Move[]): Move[] {
  let i = 0;
  while (i < moves.length && /^[Uyxz]$/.test(moves[i]!.family)) i++;
  return moves.slice(i);
}
