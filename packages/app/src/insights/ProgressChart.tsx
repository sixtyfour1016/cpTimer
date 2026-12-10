/** Progress over time: rolling average, or weekly / monthly medians with the best of each period. */
import { useMemo, useState } from 'react';
import { formatMs } from '@cube/timer';
import type { Profile } from '@cube/insights';
import { dateOf, monthOf } from './format.js';
import { useWidth } from './useWidth.js';

type Mode = 'trend' | 'week' | 'month';

interface Pt {
  at: number;
  ms: number;
  best?: number;
  count?: number;
  label: string;
}

const PAD = { left: 52, right: 12, top: 12, bottom: 24 };
const H = 230;
const BARS = 26;

function niceTicks(lo: number, hi: number, count = 4): number[] {
  const raw = (hi - lo) / count || 1000;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}

const tick = (ms: number, step: number) => {
  const t = formatMs(ms, { decimals: step >= 1000 ? 0 : step >= 100 ? 1 : 2, mode: 'round' });
  return ms < 60_000 ? `${t} s` : t;
};

export function ProgressChart({ profile }: { profile: Profile }) {
  const [mode, setMode] = useState<Mode>('trend');
  const [box, W] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const { trend, weekly, monthly } = profile;
  const modes: Mode[] = ['trend', 'week', 'month'];
  const available: Record<Mode, boolean> = {
    trend: trend.points.length >= 2,
    week: weekly.filter((b) => Number.isFinite(b.median)).length >= 2,
    month: monthly.filter((b) => Number.isFinite(b.median)).length >= 2,
  };
  const active: Mode = available[mode] ? mode : (modes.find((m) => available[m]) ?? mode);

  const points = useMemo<Pt[]>(() => {
    if (active === 'trend')
      return trend.points.map((p) => ({ at: p.at, ms: p.ms, label: `Average of ${trend.n} up to solve #${p.index}` }));
    const src = active === 'week' ? weekly : monthly;
    return src
      .filter((b) => Number.isFinite(b.median))
      .map((b) => ({
        at: b.startAt,
        ms: b.median,
        best: b.best,
        count: b.count,
        label: active === 'week' ? `Week of ${dateOf(b.startAt)}` : monthOf(b.startAt),
      }));
  }, [active, trend, weekly, monthly]);

  const model = useMemo(() => {
    if (points.length < 2) return null;
    const vals = points.flatMap((p) => [p.ms, ...(p.best !== undefined ? [p.best] : [])]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = Math.max(hi - lo, 500);
    const yMin = Math.max(0, lo - span * 0.1);
    const yMax = hi + span * 0.1;
    const t0 = points[0]!.at;
    const t1 = points.at(-1)!.at;
    const barsH = active === 'trend' ? 0 : BARS;
    const plotH = H - PAD.top - PAD.bottom - barsH;
    const x = (t: number) => PAD.left + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.left - PAD.right);
    const y = (ms: number) => PAD.top + (1 - (ms - yMin) / (yMax - yMin)) * plotH;
    const ticks = niceTicks(yMin, yMax);
    const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1000;
    const maxCount = Math.max(1, ...points.map((p) => p.count ?? 0));
    const years = (t1 - t0) / 86_400_000 > 300;
    const nLabels = Math.max(2, Math.min(5, Math.floor(W / 110)));
    const labels = Array.from({ length: nLabels }, (_, i) => t0 + ((t1 - t0) * i) / (nLabels - 1));
    return { x, y, ticks, step, t0, t1, maxCount, barsH, plotH, years, labels };
  }, [points, W, active]);

  const line = (f: (p: Pt) => number | undefined) =>
    points.flatMap((p) => (f(p) === undefined ? [] : [`${model!.x(p.at).toFixed(1)},${model!.y(f(p)!).toFixed(1)}`])).join(' ');

  const hovered = hover === null ? null : points[hover];
  const nearest = (clientX: number, el: SVGSVGElement) => {
    const px = clientX - el.getBoundingClientRect().left;
    let best = 0;
    points.forEach((p, i) => {
      if (Math.abs(model!.x(p.at) - px) < Math.abs(model!.x(points[best]!.at) - px)) best = i;
    });
    return best;
  };

  const imp = profile.improvement;

  return (
    <section className="card ins-card ins-progress" aria-label="Progress over time">
      <header className="ins-card-head">
        <div>
          <h3>Progress</h3>
          <p className="muted">
            {imp
              ? `${imp.msPerMonth <= 0 ? 'Getting faster' : 'Getting slower'} by about ${(Math.abs(imp.msPerMonth) / 1000).toFixed(2)} s per month, or ${(Math.abs(imp.msPer100) / 1000).toFixed(2)} s per 100 solves, fitted over all ${imp.n.toLocaleString()} solves across ${Math.round(imp.spanDays)} days.`
              : 'The trend needs at least 30 solves over three weeks.'}
          </p>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Chart type">
          {(
            [
              ['trend', `ao${trend.n}`],
              ['week', 'Weekly'],
              ['month', 'Monthly'],
            ] as const
          ).map(([m, label]) => (
            <button key={m} type="button" role="radio" aria-checked={active === m} disabled={!available[m]} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>
      </header>

      <div className="ins-chart" ref={box}>
        {!model ? (
          <p className="ins-empty muted">The chart appears once you have a couple of weeks of solves, or a dozen at least.</p>
        ) : (
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={`Solve time over time, ${active === 'trend' ? `rolling average of ${trend.n}` : active === 'week' ? 'weekly medians' : 'monthly medians'}`}
            onPointerMove={(e) => setHover(nearest(e.clientX, e.currentTarget))}
            onPointerLeave={() => setHover(null)}
          >
            {model.ticks.map((t) => (
              <g key={t}>
                <line className="ins-grid" x1={PAD.left} x2={W - PAD.right} y1={model.y(t)} y2={model.y(t)} />
                <text className="ins-axis" x={PAD.left - 6} y={model.y(t) + 4} textAnchor="end">
                  {tick(t, model.step)}
                </text>
              </g>
            ))}
            {model.labels.map((t, i) => (
              <text
                key={i}
                className="ins-axis"
                x={model.x(t)}
                y={H - 6}
                textAnchor={i === 0 ? 'start' : i === model.labels.length - 1 ? 'end' : 'middle'}
              >
                {model.years ? monthOf(t) : dateOf(t, false)}
              </text>
            ))}
            {active === 'trend' && (
              <polygon
                className="ins-area"
                points={`${model.x(points[0]!.at)},${PAD.top + model.plotH} ${line((p) => p.ms)} ${model.x(points.at(-1)!.at)},${PAD.top + model.plotH}`}
              />
            )}
            {active !== 'trend' && <polyline className="ins-line ins-best" points={line((p) => p.best)} />}
            <polyline className="ins-line" points={line((p) => p.ms)} />
            {active !== 'trend' &&
              points.map((p, i) => (
                <g key={p.at}>
                  <circle className="ins-dot" cx={model.x(p.at)} cy={model.y(p.ms)} r={i === hover ? 5 : 3} />
                  <rect
                    className="ins-count"
                    x={model.x(p.at) - 3}
                    width={6}
                    y={H - PAD.bottom - ((p.count ?? 0) / model.maxCount) * (model.barsH - 4)}
                    height={((p.count ?? 0) / model.maxCount) * (model.barsH - 4)}
                    rx={2}
                  />
                </g>
              ))}
            {hovered && (
              <>
                <line className="ins-cursor" x1={model.x(hovered.at)} x2={model.x(hovered.at)} y1={PAD.top} y2={H - PAD.bottom} />
                <circle className="ins-dot" cx={model.x(hovered.at)} cy={model.y(hovered.ms)} r={5} />
              </>
            )}
          </svg>
        )}
      </div>

      <p className="ins-readout" aria-live="polite">
        {hovered ? (
          <>
            <strong>{formatMs(hovered.ms)}</strong>
            <span className="muted">
              {' '}
              {hovered.label}
              {hovered.best !== undefined && ` · best ${formatMs(hovered.best)}`}
              {hovered.count !== undefined && ` · ${hovered.count} solves`}
            </span>
          </>
        ) : (
          <span className="muted">
            {active === 'trend'
              ? `Rolling average of ${trend.n} solves, trimmed like a WCA average.`
              : 'Median of each period (solid), its best solve (dashed), and the number of solves (bars). Hover for details.'}
          </span>
        )}
      </p>
    </section>
  );
}
