import { useEffect, useMemo, useState } from 'react';
import { parseAlg } from '@cube/engine';
import {
  IGNORABLE,
  sameAlg,
  turnCount,
  type CaseDef,
  type CaseStats,
  type CaseStatus,
  type SheetEntry,
  type Warning,
  type WarningKind,
} from '@cube/trainer';
import { Icon, Modal } from '../components/Modal.js';
import { CaseDiagram } from './CaseDiagram.js';

interface Props {
  def: CaseDef | null;
  stats: CaseStats | undefined;
  entry: SheetEntry | undefined;
  /** Every warning for the case, including ignored ones. */
  warnings: readonly Warning[];
  onClose: () => void;
  onEntry: (patch: Partial<Omit<SheetEntry, 'caseId'>>) => void;
  onDrill: () => void;
}

const s2n = (ms: number) => (Number.isFinite(ms) ? (ms / 1000).toFixed(2) : '—');

export const STATUS_LABEL: Record<CaseStatus, string> = {
  'not-learned': 'Not learned',
  learning: 'Learning',
  learned: 'Learned',
};

/** Seconds, or a dash for cases only seen in untimed (archive) solves. */

/** Ignore (or restore) one kind of warning for a case. */
export const toggleIgnored = (entry: SheetEntry | undefined, kind: WarningKind, ignore: boolean) => {
  const rest = (entry?.ignored ?? []).filter((k) => k !== kind);
  const ignored = ignore ? [...rest, kind] : rest;
  return { ignored: ignored.length ? ignored : undefined };
};

/** One case: picture, status, your algorithm, the ones you actually turn, and its warnings. */
export function CaseDetail({ def, stats, entry, warnings, onClose, onEntry, onDrill }: Props) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showIgnored, setShowIgnored] = useState(false);
  useEffect(() => {
    setDraft(entry?.alg ?? '');
    setError(null);
  }, [def?.id, entry?.alg]);
  useEffect(() => setShowIgnored(false), [def?.id]);

  const save = (alg: string) => {
    const text = alg.trim();
    if (!text) return onEntry({ alg: undefined });
    try {
      parseAlg(text);
      setError(null);
      onEntry({ alg: text });
    } catch {
      setError('Not valid notation');
    }
  };

  // The standard algorithm and the ones seen in solves, as one list.
  const algs = useMemo(() => {
    if (!def) return [];
    const used = stats?.algs.slice(0, 4) ?? [];
    // Spellings differing only by end rotations are one algorithm; the standard spelling is shown.
    const rows = [{ alg: def.alg, count: 0, standard: true }];
    for (const u of used) {
      const row = rows.find((r) => sameAlg(r.alg, u.alg));
      if (row) row.count += u.count;
      else rows.push({ alg: u.alg, count: u.count, standard: false });
    }
    rows.sort((x, y) => y.count - x.count);
    return rows;
  }, [def, stats]);

  const isIgnored = (w: Warning) => IGNORABLE.has(w.kind) && (entry?.ignored ?? []).includes(w.kind);
  const active = warnings.filter((w) => !isIgnored(w));
  const ignored = warnings.filter(isIgnored);
  const yours = entry?.alg ?? null;

  return (
    <Modal open={def !== null} onClose={onClose} title={def ? caseTitle(def) : ''} className="case-dialog">
      {def && (
        <div className="case-detail">
          <div className="case-figure">
            <CaseDiagram def={def} size={168} />
            <p className="muted">{def.group}</p>
          </div>

          <div className="case-info">
            <div className="status-picker" role="radiogroup" aria-label="Status">
              {(Object.keys(STATUS_LABEL) as CaseStatus[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  className={`status-${s}`}
                  aria-checked={entry?.status === s}
                  onClick={() => onEntry({ status: entry?.status === s ? undefined : s })}
                >
                  <span className="status-dot" aria-hidden="true" />
                  {STATUS_LABEL[s]}
                </button>
              ))}
            </div>

            {(active.length > 0 || ignored.length > 0) && (
              <section className="problems" aria-label="Warnings">
                {active.length === 0 && <p className="problems-clear muted">No active warnings.</p>}
                <ul>
                  {active.map((w) => (
                    <li key={w.kind} className={IGNORABLE.has(w.kind) ? 'problem warn' : 'problem info'}>
                      <Icon name={IGNORABLE.has(w.kind) ? 'warning' : 'info'} size={15} />
                      <span>{w.message}</span>
                      {IGNORABLE.has(w.kind) && (
                        <button
                          type="button"
                          className="text-button"
                          title="Stop warning about this for this case"
                          onClick={() => onEntry(toggleIgnored(entry, w.kind, true))}
                        >
                          Ignore
                        </button>
                      )}
                    </li>
                  ))}
                  {showIgnored &&
                    ignored.map((w) => (
                      <li key={w.kind} className="problem ignored">
                        <Icon name="warning" size={15} />
                        <span>{w.message}</span>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => onEntry(toggleIgnored(entry, w.kind, false))}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                </ul>
                {ignored.length > 0 && (
                  <button
                    type="button"
                    className="text-button problems-toggle"
                    onClick={() => setShowIgnored((v) => !v)}
                  >
                    {showIgnored ? 'Hide ignored' : `${ignored.length} ignored`}
                  </button>
                )}
              </section>
            )}

            <label className="field alg-field">
              <span className="alg-field-label">Your algorithm</span>
              <span className="alg-field-row">
                <input
                  className="alg-input"
                  value={draft}
                  placeholder="Type the algorithm you use"
                  aria-label="Your algorithm"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => save(draft)}
                  onKeyDown={(e) => e.key === 'Enter' && save(draft)}
                />
                {draft.trim() !== def.alg && (
                  <button
                    type="button"
                    className="alg-standard"
                    onClick={() => {
                      setDraft(def.alg);
                      save(def.alg);
                    }}
                  >
                    Use standard algorithm
                  </button>
                )}
              </span>
              {!yours && !draft && <span className="muted alg-hint">Empty: the standard algorithm is used.</span>}
            </label>
            {error && <p className="field-error">{error}</p>}

            <div className="alg-list">
              <h4>Algorithms</h4>
              <ul>
                {algs.map((a) => {
                  const mine = yours !== null && sameAlg(a.alg, yours);
                  return (
                    <li key={a.alg} className={mine ? 'mine' : undefined}>
                      <code className="alg-moves">{moves(a.alg)}</code>
                      <span className="alg-meta">
                        {a.standard && <span className="tag">Standard</span>}
                        {a.count > 0 && <span className="tag">{a.count}× in solves</span>}
                        <span className="muted">{turnCount(a.alg)} moves</span>
                      </span>
                      {mine ? (
                        <span className="alg-mine">
                          <Icon name="check" size={14} /> Yours
                        </span>
                      ) : (
                        <button type="button" className="text-button" onClick={() => save(a.alg)}>
                          Make mine
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {stats ? (
              <dl className="case-numbers">
                <div>
                  <dt>Times seen</dt>
                  <dd>{stats.count}</dd>
                </div>
                <div>
                  <dt>Recognition (s)</dt>
                  <dd>{s2n(stats.recognitionMs)}</dd>
                </div>
                <div>
                  <dt>Execution (s)</dt>
                  <dd>{s2n(stats.executionMs)}</dd>
                </div>
                <div>
                  <dt>Moves (avg)</dt>
                  <dd>{Math.round(stats.moveCount)}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">Not seen yet in your solves or drills.</p>
            )}

            <div className="case-actions">
              <button type="button" className="primary" onClick={onDrill}>
                Drill this case
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export const caseTitle = (def: CaseDef) => (def.nickname ? `${def.name} · ${def.nickname}` : def.name);

/** Each move in its own no-break span, so an algorithm wraps between moves and never inside one. */
const moves = (alg: string) =>
  alg
    .split(/\s+/)
    .filter(Boolean)
    .map((m, i) => (
      <span key={i} className="alg-move">
        {m}
      </span>
    ));
