/** Bars above and below a baseline: how much faster or slower you are in each slice of the day or week. */
import type { Slice } from '@cube/insights';
import { deltaLabel, seconds } from '@cube/insights';

interface Props {
  title: string;
  slices: readonly Slice[];
  labels: readonly string[];
  /** Slices with fewer solves are drawn faint and carry no claim. */
  minCount: number;
}

export function SliceChart({ title, slices, labels, minCount }: Props) {
  const maxAbs = Math.max(
    300,
    ...slices.filter((s) => s.count >= minCount && Number.isFinite(s.deltaMs)).map((s) => Math.abs(s.deltaMs)),
  );
  const maxCount = Math.max(1, ...slices.map((s) => s.count));
  return (
    <div className="ins-slices">
      <h4>{title}</h4>
      <div className="ins-slice-grid" style={{ gridTemplateColumns: `repeat(${slices.length}, minmax(0, 1fr))` }}>
        {slices.map((s, i) => {
          const enough = s.count >= minCount && Number.isFinite(s.deltaMs);
          const frac = enough ? Math.min(1, Math.abs(s.deltaMs) / maxAbs) : 0;
          const faster = s.deltaMs < 0;
          return (
            <div
              key={s.key}
              className={`ins-slice${enough ? '' : ' faint'}`}
              title={
                enough
                  ? `${labels[i]}: ${s.count} solves, mean ${seconds(s.mean)}, ${seconds(s.deltaMs)} ${faster ? 'faster' : 'slower'} than the solves around them`
                  : `${labels[i]}: ${s.count} solves, too few to compare (needs ${minCount})`
              }
            >
              <div className="ins-slice-bars">
                <div className="ins-slice-half up">
                  {enough && faster && (
                    <>
                      <span className="ins-slice-value fast">{deltaLabel(s.deltaMs)}</span>
                      <span className="ins-bar fast" style={{ height: `calc((100% - var(--val-h)) * ${frac})` }} />
                    </>
                  )}
                </div>
                <div className="ins-slice-half down">
                  {enough && !faster && (
                    <>
                      <span className="ins-bar slow" style={{ height: `calc((100% - var(--val-h)) * ${frac})` }} />
                      <span className="ins-slice-value slow">{deltaLabel(s.deltaMs)}</span>
                    </>
                  )}
                </div>
              </div>
              <span className="ins-slice-label">{labels[i]}</span>
              <span className="ins-slice-count" style={{ opacity: 0.35 + 0.65 * (s.count / maxCount) }}>
                {s.count}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
