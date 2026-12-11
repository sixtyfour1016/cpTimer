import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatMs, formatResult, type Penalty } from '@cube/timer';
import type { EventId } from '@cube/timer';
import { scrambleTypeLabel } from '../scramble/index.js';
import type { CubeRow } from '../gear/types.js';
import type { SolveRow } from '../data/db.js';
import type { ListColumn, TimesOptions } from '../layout/panel-options.js';
import { ContextMenu, type ContextMenuEntry } from './ContextMenu.js';
import { GradeIndicator, ReconstructionIndicator } from './GradeBadge.js';
import { gradeSessionSolves, type GradeResult } from './solve-grade.js';
import { WINDOW_STEP, growWindow, visibleIndices } from './times-model.js';
import './TimesList.css';

interface Props {
  event: EventId;
  solves: readonly SolveRow[];
  /** The rolling average or mean ending at each solve, for a list column. */
  rolling: (column: Exclude<ListColumn, 'none'>) => readonly number[];
  /** Solved count, mean and sum of the session, for the line above the list. */
  summary: { solved: number; count: number; mean: number; sum: number };
  decimals: 2 | 3;
  onOpen: (index: number) => void;
  onPenalty: (solve: SolveRow, penalty: Penalty) => void;
  /** Cubes a solve can be assigned to (the current event's, archived left out). */
  cubes: readonly CubeRow[];
  onCube: (solve: SolveRow, cube: CubeRow | undefined) => void;
  onCopyScramble: (solve: SolveRow) => void;
  onRedo: (solve: SolveRow) => void;
  onDelete: (solve: SolveRow) => void;
  options: TimesOptions;
  /** How far each solve's video reconstruction has got (0..1), or null when none is running for it. */
  reconstructProgress?: (solveId: string) => number | null;
  /** The session's solves are still being read: placeholder rows, not "No solves yet". */
  loading?: boolean;
  /** The panel's own entries (Configure Times…, Edit layout), after the solve's in its menu. */
  panelEntries?: readonly ContextMenuEntry[];
}

const LONG_PRESS_MS = 500;

interface MenuState {
  solve: SolveRow;
  x: number;
  y: number;
}

/** Newest first by default, with the rolling ao5 and ao12 ending at each solve. Click a row to open the solve. */
export function TimesList({ event, solves, rolling, summary, decimals, onOpen, onPenalty, cubes, onCube, onCopyScramble, onRedo, onDelete, options, reconstructProgress, loading = false, panelEntries = [] }: Props) {
  const { density, showIndex, column1, column2, showCube, newestFirst, showSummary, showSum } = options;
  const columns = [column1, column2].filter((c): c is Exclude<ListColumn, 'none'> => c !== 'none');
  const columnValues = columns.map((c) => rolling(c));
  // csTimer draws the session's best single and best averages in the PB colour.
  const bestSingle = useMemo(() => bestIndex(solves.map((s) => (s.penalty === 'DNF' ? Infinity : s.timeMs + (s.penalty === '+2' ? 2000 : 0)))), [solves]);
  const bestInColumn = columnValues.map(bestIndex);
  const [shown, setShown] = useState<number>(WINDOW_STEP);
  const sentinel = useRef<HTMLDivElement>(null);
  const cubeNames = useMemo(() => new Map(cubes.map((c) => [c.id, c.name])), [cubes]);
  // A different session or event starts again from the newest rows.
  const firstId = solves[0]?.id;
  useEffect(() => setShown(WINDOW_STEP), [event, newestFirst, firstId]);
  const total = solves.length;
  const visible = useMemo(() => visibleIndices(total, shown, newestFirst), [total, shown, newestFirst]);
  const { indices, remaining } = visible;
  const gradeCandidateIds = useMemo(() => new Set(indices.map((i) => solves[i]!.id)), [indices, solves]);
  const gradeById = useMemo(() => event === '333' ? gradeSessionSolves(solves, gradeCandidateIds) : new Map<string, GradeResult>(), [event, solves, gradeCandidateIds]);
  // Load more as the end of the list nears the visible area.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown >= total) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown((n) => growWindow(total, n));
      },
      { rootMargin: '300px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, total]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  const cancelPress = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  const avg = (ms: number | undefined) => formatMs(ms ?? NaN, { decimals, mode: 'round' });

  if (loading && solves.length === 0) {
    return (
      <div className="times-loading" aria-busy="true" aria-label="Loading solves">
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="skeleton-line" style={{ width: `${88 - i * 9}%` }} />
        ))}
      </div>
    );
  }

  if (solves.length === 0) {
    return (
      <div className="times-empty">
        <p>No solves yet.</p>
        <p className="muted">Hold space and let go to start, or tap the timer on a phone.</p>
      </div>
    );
  }

  const rows = [];
  for (const index of indices) {
    const solve = solves[index]!;
    const grade = gradeById.get(solve.id);
    rows.push(
      <tr
        key={solve.id}
        onClick={() => onOpen(index)}
        className={[solve.penalty === 'DNF' ? 'dnf' : '',].filter(Boolean).join(' ') || undefined}
        onContextMenu={(e) => {
          e.preventDefault();
          cancelPress();
          setMenu({ solve, x: e.clientX, y: e.clientY });
        }}
        onPointerDown={(e) => {
          if (e.pointerType !== 'touch') return;
          cancelPress();
          const { clientX: x, clientY: y } = e;
          press.current = { x, y, timer: window.setTimeout(() => setMenu({ solve, x, y }), LONG_PRESS_MS) };
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) cancelPress();
        }}
        onPointerUp={cancelPress}
        onPointerCancel={cancelPress}
      >
        {showIndex && (
          <td className="index-cell">
            {solve.comment ? '*' : ''}
            {index + 1}
          </td>
        )}
        <td className={bestSingle === index ? 'time-cell pb' : 'time-cell'}>
          <span className="time-wrap">
          <button
            type="button"
            className="time-button"
            title={solve.penalty === 'DNF' ? `DNF, solved in ${formatMs(solve.timeMs, { decimals })}` : undefined}
            onKeyDown={(e) => {
              if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                setMenu({ solve, x: r.left, y: r.bottom });
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              onOpen(index);
            }}
          >
            {solve.penalty === 'DNF' ? (
              <>
                DNF <span className="dnf-time">({formatMs(solve.timeMs, { decimals })})</span>
              </>
            ) : (
              formatResult(solve, { decimals })
            )}
          </button>
          {solve.scrambleType && solve.scrambleType !== 'wca' && (
            <span
              className="practice-dot"
              title={`Practice scramble: ${scrambleTypeLabel(event, solve.scrambleType)}`}
              aria-label={`practice scramble, ${scrambleTypeLabel(event, solve.scrambleType)}`}
            />
          )}
          {solve.comment && <span className="has-comment" title={solve.comment} aria-label="has a comment" />}
          </span>
          {grade && <GradeIndicator result={grade} compact />}
          <ReconstructionIndicator
            reconstruction={solve.reconstruction}
            verified={grade?.status !== 'unverified' && solve.reconstruction?.source !== 'archive'}
          />
          {(() => {
            const p = reconstructProgress?.(solve.id);
            if (p === null || p === undefined) return null;
            const pct = Math.round(100 * p);
            return (
              <span className="recon-bar" role="progressbar" aria-label="Reconstructing from video" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} title={p === 0 ? 'Waiting to reconstruct' : `Reconstructing: ${pct}%`}>
                <span style={{ width: `${Math.max(4, pct)}%` }} />
              </span>
            );
          })()}
        </td>
        {columnValues.map((values, c) => (
          <td key={columns[c]} className={bestInColumn[c] === index ? 'pb' : undefined}>
            {avg(values[index])}
          </td>
        ))}
        {showCube && <td className="cube-cell">{solve.cubeId !== undefined ? (cubeNames.get(solve.cubeId) ?? '') : ''}</td>}
      </tr>,
    );
  }

  return (
    <section className={`times times--${density}`} aria-label="Solves">
      {showSummary && (
        <p className="times-summary">
          <span>
            solve: {summary.solved}/{summary.count}
          </span>
          <span>mean: {avg(summary.mean)}</span>
          {showSum && <span>sum: {formatMs(summary.sum, { decimals })}</span>}
        </p>
      )}
      <table>
        <thead>
          <tr>
            {showIndex && (
              <th scope="col" className="index-head">
                #
              </th>
            )}
            <th scope="col">time</th>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
            {showCube && <th scope="col" className="cube-head">cube</th>}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {remaining > 0 && <div ref={sentinel} className="times-sentinel" aria-hidden="true" />}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.solve)} onClose={closeMenu} />}
    </section>
  );

  function menuItems(solve: SolveRow): ContextMenuEntry[] {
    const penalty = (p: Penalty, label: string): ContextMenuEntry => ({
      label,
      checked: solve.penalty === p,
      onSelect: () => onPenalty(solve, p),
    });
    const index = solves.indexOf(solve);
    return [
      { label: 'Open solve', onSelect: () => onOpen(index) },
      { kind: 'separator' },
      { kind: 'label', label: 'Penalty' },
      penalty('OK', 'OK'),
      penalty('+2', '+2'),
      penalty('DNF', 'DNF'),
      ...(cubes.length > 0 || solve.cubeId !== undefined
        ? ([
            { kind: 'separator' },
            { kind: 'label', label: 'Set cube' },
            { label: 'None', checked: solve.cubeId === undefined, onSelect: () => onCube(solve, undefined) },
            ...cubes.map((c) => ({
              label: c.name,
              checked: solve.cubeId === c.id,
              onSelect: () => onCube(solve, c),
            })),
          ] satisfies ContextMenuEntry[])
        : []),
      { kind: 'separator' },
      { label: 'Copy scramble', onSelect: () => onCopyScramble(solve), disabled: !solve.scramble },
      { label: 'Redo', onSelect: () => onRedo(solve), disabled: !solve.scramble },
      { kind: 'separator' },
      { label: 'Delete', danger: true, onSelect: () => onDelete(solve) },
      ...(panelEntries.length ? [{ kind: 'separator' } as const, ...panelEntries] : []),
    ];
  }
}

/** Index of the smallest finite value, or -1 when there is none (all DNF or not yet reached). */
function bestIndex(values: readonly number[]): number {
  let best = -1;
  values.forEach((v, i) => {
    if (Number.isFinite(v) && (best < 0 || v < values[best]!)) best = i;
  });
  return best;
}
