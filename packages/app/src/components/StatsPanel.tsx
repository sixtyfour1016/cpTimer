import { formatMs, type SessionSummary } from '@cube/timer';
import type { StatsOptions } from '../layout/panel-options.js';
import './StatsPanel.css';

interface Props {
  summary: SessionSummary;
  /** Effective time of the latest solve. */
  latest: number;
  /** BPA/WPA for the ao5 in progress and the single needed for a best ao5, when shown. */
  outlook: { bpa: number; wpa: number; toBeat: number | null } | null;
  decimals: 2 | 3;
  options: StatsOptions;
  onOpenSolve: (endIndex: number) => void;
}

/** Headline numbers as cards, then the full table of averages. */
export function StatsPanel({ summary, latest, outlook, decimals, options, onOpenSolve }: Props) {
  const single = (ms: number) => formatMs(ms, { decimals });
  const avg = (ms: number) => formatMs(ms, { decimals, mode: 'round' });
  const byLabel = (label: string) => summary.averages.find((a) => a.label === label);

  // Cards and rows follow the user's order; averages that are not in the summary are skipped.
  const cards = options.cards.flatMap((label) => {
    if (label === 'single') {
      return [<StatCard key="single" label="single" current={single(latest)} best={single(summary.best)} />];
    }
    const a = byLabel(label);
    return a ? [<StatCard key={label} label={label} current={avg(a.current)} best={avg(a.best)} />] : [];
  });
  // The single row reads like csTimer's "time": the latest solve, and the best single.
  type Row = { label: string; current: number; best: number; bestEndIndex: number | null; isSingle: boolean };
  const rows = options.rows.flatMap((label): Row[] => {
    if (label === 'single') return [{ label: 'time', current: latest, best: summary.best, bestEndIndex: null, isSingle: true }];
    const a = byLabel(label);
    // As in csTimer, an average's row appears once there are enough solves for it.
    return a && summary.count >= a.n ? [{ ...a, isSingle: false }] : [];
  });

  return (
    <section className="stats" aria-label="Session statistics">
      {cards.length > 0 && <div className="stat-cards">{cards}</div>}

      {options.showOutlook && outlook && (
        <p className="outlook">
          <span>
            BPA <strong>{avg(outlook.bpa)}</strong>
          </span>
          <span>
            WPA <strong>{avg(outlook.wpa)}</strong>
          </span>
          {outlook.toBeat !== null && (
            <span>
              PB ao5 if under <strong>{single(outlook.toBeat)}</strong>
            </span>
          )}
        </p>
      )}

      {rows.length > 0 && (
        <table className="stats-table">
          <thead>
            <tr>
              <th scope="col" />
              <th scope="col">current</th>
              <th scope="col">best</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.label}>
                <th scope="row">{a.label}</th>
                <td>{a.isSingle ? single(a.current) : avg(a.current)}</td>
                <td>
                  {a.bestEndIndex === null ? (
                    a.isSingle ? single(a.best) : avg(a.best)
                  ) : (
                    <button type="button" className="link-cell" onClick={() => onOpenSolve(a.bestEndIndex!)}>
                      {avg(a.best)}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {options.showFooter && (
        <dl className="stats-footer">
          <div>
            <dt>solves</dt>
            <dd>
              {summary.solved}/{summary.count}
            </dd>
          </div>
          <div>
            <dt>mean</dt>
            <dd>{avg(summary.mean)}</dd>
          </div>
          <div>
            <dt>median</dt>
            <dd>{avg(summary.median)}</dd>
          </div>
          <div>
            <dt>σ</dt>
            <dd>{avg(summary.stdDev)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

function StatCard({ label, current, best }: { label: string; current: string; best: string }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <span className="stat-current">{current}</span>
      <span className="stat-best">best {best}</span>
    </div>
  );
}
