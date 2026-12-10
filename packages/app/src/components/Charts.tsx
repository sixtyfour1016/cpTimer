/**
 * Hand-drawn SVG charts: no chart library, so they theme with CSS variables
 * and cost nothing to load.
 */
import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { effectiveMs, formatMs, type Result } from '@cube/timer';
import type { HistogramOptions, TrendOptions } from '../layout/panel-options.js';
import { HOVER_EXTRA, chooseBucket, dotRadius, downsample, histogramLabels, windowStart, yRange } from './chart-model.js';
import './Charts.css';

const PAD = { left: 40, right: 10, top: 10, bottom: 22 };
/** The histogram's bottom margin: bar bottoms, a clear gap, then the bin-edge labels. */
const HIST_BOTTOM = 32;
let clipSeq = 0;

/**
 * The element's size in CSS pixels, kept current with a ResizeObserver, so
 * charts draw at 1:1 scale and text stays the same size in any card. The ref
 * is a callback, so the observer follows the element if it is replaced (the
 * empty state and the chart are different elements).
 */
function useSize<T extends Element>(): [(el: T | null) => void, { width: number; height: number }] {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 600, height: 200 });
  useEffect(() => {
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width > 0 && height > 0) setSize({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return [setEl, size];
}

interface TrendProps {
  results: readonly Result[];
  ao5: readonly number[];
  ao12: readonly number[];
  ao100: readonly number[];
  options: TrendOptions;
  onOpen: (index: number) => void;
}

/**
 * Singles as dots with rolling average lines. The y axis spans the 2nd to
 * 98th percentile of what is drawn so one bad solve does not flatten the rest.
 * Long windows are down-sampled for drawing; hover and click still resolve to
 * a real solve.
 */
export function TrendChart({ results, ao5, ao12, ao100, options, onOpen }: TrendProps) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [box, { width: W, height: H }] = useSize<HTMLDivElement>();
  const start = windowStart(results.length, options.window);
  const clipId = useRef(`trend-clip-${++clipSeq}`).current;
  const r = dotRadius(options.dotSize);
  const { singles, ao5: showAo5, ao12: showAo12, ao100: showAo100 } = options;

  const model = useMemo(() => {
    const ms = results.slice(start).map(effectiveMs);
    if (ms.filter(Number.isFinite).length < 2) return null;
    const slice = (v: readonly number[]) => v.slice(start, start + ms.length);
    const series = [
      { key: 'ao5', on: showAo5, values: ao5 },
      { key: 'ao12', on: showAo12, values: ao12 },
      { key: 'ao100', on: showAo100, values: ao100 },
    ].filter((s) => s.on);
    const range = yRange(ms, series.map((s) => slice(s.values)), singles);
    if (!range) return null;
    const { yMin, yMax } = range;
    const n = Math.max(ms.length - 1, 1);
    const inset = r + HOVER_EXTRA + 1;
    const x = (i: number) => PAD.left + inset + ((i - start) / n) * Math.max(W - PAD.left - PAD.right - 2 * inset, 1);
    // Solves beyond either end of the axis are pinned to the plot's edge.
    const y = (v: number) =>
      PAD.top +
      inset +
      (1 - (Math.min(Math.max(v, yMin), yMax) - yMin) / (yMax - yMin)) * Math.max(H - PAD.top - PAD.bottom - 2 * inset, 1);
    const drawn = downsample(ms).map((i) => start + i);
    const dots = singles ? drawn.map((index) => ({ index, ms: ms[index - start]! })) : [];
    const line = (values: readonly number[]) => {
      const segs: string[][] = [[]];
      for (const index of drawn) {
        const v = values[index];
        if (v !== undefined && Number.isFinite(v)) segs.at(-1)!.push(`${x(index).toFixed(1)},${y(v).toFixed(1)}`);
        else if (segs.at(-1)!.length > 0) segs.push([]);
      }
      return segs.filter((s) => s.length > 1).map((s) => s.join(' '));
    };
    const ticks = niceTicks(yMin, yMax, 4);
    // Enough decimals that neighbouring ticks never print the same label.
    const step = ticks.length > 1 ? ticks[1]! - ticks[0]! : 1000;
    const tickDecimals = (step >= 1000 ? 0 : step >= 100 ? 1 : 2) as 0 | 1 | 2;
    const lines = series.map((s) => ({ key: s.key, segs: line(s.values) }));
    return { count: ms.length, dots, x, y, yTop: PAD.top + inset, ticks, tickDecimals, lines, inset };
  }, [results, ao5, ao12, ao100, start, W, H, r, singles, showAo5, showAo12, showAo100]);

  if (!model) return <ChartEmpty box={box}>The trend chart appears after a couple of solves.</ChartEmpty>;

  /** The real solve index under the pointer, found arithmetically so it costs nothing at any window size. */
  const nearest = (clientX: number) => {
    const rect = svg.current!.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * W;
    const width = Math.max(W - PAD.left - PAD.right - 2 * model.inset, 1);
    const t = Math.min(Math.max((px - PAD.left - model.inset) / width, 0), 1);
    return start + Math.round(t * Math.max(model.count - 1, 1));
  };

  const hoveredResult = hover === null ? undefined : results[hover];
  const hoveredMs = hoveredResult ? effectiveMs(hoveredResult) : null;
  const legend: Array<[string, string]> = [];
  if (singles) legend.push(['dot-legend', 'single']);
  if (showAo5) legend.push(['ao5-legend', 'ao5']);
  if (showAo12) legend.push(['ao12-legend', 'ao12']);
  if (showAo100) legend.push(['ao100-legend', 'ao100']);

  return (
    <figure className="chart">
      <div className="chart-box" ref={box}>
        <svg
          ref={svg}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Trend of solve times with rolling averages"
          onPointerMove={(e) => setHover(nearest(e.clientX))}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => onOpen(nearest(e.clientX))}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={PAD.left} y={PAD.top} width={Math.max(W - PAD.left - PAD.right, 1)} height={Math.max(H - PAD.top - PAD.bottom, 1)} />
            </clipPath>
          </defs>
          {model.ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={model.y(t)} y2={model.y(t)} />
              <text className="axis" x={PAD.left - 6} y={model.y(t) + 4} textAnchor="end">
                {formatMs(t, { decimals: model.tickDecimals, mode: 'round' })}
              </text>
            </g>
          ))}
          <g clipPath={`url(#${clipId})`}>
            {model.dots.map((p) => (
              <circle
                key={p.index}
                className={Number.isFinite(p.ms) ? 'dot' : 'dot dnf'}
                cx={model.x(p.index)}
                cy={Number.isFinite(p.ms) ? model.y(p.ms) : model.yTop}
                r={r}
              />
            ))}
            {singles && hover !== null && hoveredMs !== null && (
              <circle
                className={Number.isFinite(hoveredMs) ? 'dot' : 'dot dnf'}
                cx={model.x(hover)}
                cy={Number.isFinite(hoveredMs) ? model.y(hoveredMs) : model.yTop}
                r={r + HOVER_EXTRA}
              />
            )}
            {[...model.lines].reverse().map((l) =>
              l.segs.map((d, i) => <polyline key={`${l.key}-${i}`} className={`line ${l.key}`} points={d} />),
            )}
          </g>
          {hover !== null && hoveredMs !== null && (
            <line className="cursor" x1={model.x(hover)} x2={model.x(hover)} y1={PAD.top} y2={H - PAD.bottom} />
          )}
        </svg>
      </div>
      <figcaption>
        {legend.map(([cls, label]) => (
          <span key={cls} className={`legend ${cls}`}>
            {label}
          </span>
        ))}
        {hoveredMs !== null && hover !== null && (
          <span className="chart-readout">
            #{hover + 1} · {formatMs(hoveredMs)}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** Times in buckets: automatic (half-second, wider for slow events) or the width picked in options. */
export function Histogram({ results, options }: { results: readonly Result[]; options: HistogramOptions }) {
  const [box, { width: W, height: H }] = useSize<HTMLDivElement>();
  const model = useMemo(() => {
    const times = results
      .map(effectiveMs)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    if (times.length < 3) return null;
    const lo = times[Math.floor(times.length * 0.02)]!;
    const hi = times[Math.ceil(times.length * 0.98) - 1]!;
    const bucket = chooseBucket(options.bucket, lo, hi);
    const first = Math.floor(lo / bucket) * bucket;
    const count = Math.max(1, Math.floor((hi - first) / bucket) + 1);
    const bins = new Array<number>(count).fill(0);
    for (const t of times) {
      const b = Math.floor((t - first) / bucket);
      if (b >= 0 && b < count) bins[b]!++;
    }
    return { bins, first, bucket, max: Math.max(...bins) };
  }, [results, options.bucket]);

  if (!model) return <ChartEmpty box={box}>The distribution appears after a few solves.</ChartEmpty>;
  const plotW = Math.max(W - PAD.left - PAD.right, 1);
  const barW = plotW / model.bins.length;
  const usable = Math.max(H - PAD.top - HIST_BOTTOM, 1);
  const baseline = PAD.top + usable;
  // Labels sit on bin edges at round values, at least 44px apart.
  const labels = histogramLabels(model.first, model.bucket, model.bins.length, barW);
  const edgeLabel = (v: number) => formatMs(v, { decimals: labels.decimals, mode: 'round' });
  const decimals = 1;

  return (
    <figure className="chart">
      <div className="chart-box" ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Distribution of solve times">
          <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={baseline} y2={baseline} />
          {model.bins.map((c, i) => {
            const h = (c / model.max) * usable;
            const x = PAD.left + i * barW;
            return (
              <rect
                key={i}
                className="bar"
                x={x + 1}
                width={Math.max(barW - 2, 1)}
                y={baseline - h}
                height={h}
                rx={3}
              >
                <title>
                  {formatMs(model.first + i * model.bucket, { decimals: 1 })}–
                  {formatMs(model.first + (i + 1) * model.bucket, { decimals: 1 })}: {c}
                </title>
              </rect>
            );
          })}
          {labels.values.map((v) => (
            <text key={v} className="axis" x={PAD.left + ((v - model.first) / model.bucket) * barW} y={baseline + 21} textAnchor="middle">
              {edgeLabel(v)}
            </text>
          ))}
        </svg>
      </div>
    </figure>
  );
}

/** The empty state keeps the measured box mounted, so the size is known when data arrives. */
function ChartEmpty({ box, children }: { box: Ref<HTMLDivElement>; children: string }) {
  return (
    <figure className="chart">
      <div className="chart-box" ref={box}>
        <p className="chart-empty muted">{children}</p>
      </div>
    </figure>
  );
}

/** About `count` round tick values between lo and hi. */
function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t);
  return ticks;
}
