/** Where the time goes in a solve, you against real solvers at your speed. */
import { useWidth } from './useWidth.js';
import { formatMs } from '@cube/timer';
import { PHASE_LABELS, type PhaseKey, type Profile } from '@cube/insights';
import { percent } from '@cube/insights';

interface Seg {
  id: string;
  label: string;
  share: number;
}

/** The four exclusive stretches of a solve, from shares that overlap (F2L contains cross+1, LL contains PLL). */
function segments(cross1: number, f2l: number, ll: number, pll: number): Seg[] {
  const segs: Seg[] = [
    { id: 'cross1', label: 'Cross + 1', share: cross1 },
    { id: 'f2l', label: 'Rest of F2L', share: Math.max(0, f2l - cross1) },
    { id: 'oll', label: 'OLL', share: Math.max(0, ll - pll) },
    { id: 'pll', label: 'PLL', share: pll },
  ];
  const sum = segs.reduce((n, s) => n + s.share, 0) || 1;
  return segs.map((s) => ({ ...s, share: s.share / sum }));
}

/** Rough width of a monospace label at the segment font size (12 px), plus side padding. */
const textPx = (t: string) => t.length * 7.4 + 12;

/** The text a segment can show without being clipped or wrapping: the full label, the share, or nothing (the legend names it). */
function fitLabel(s: Seg, px: number): string {
  const pct = percent(s.share);
  const full = `${s.label} ${pct}`;
  if (px >= textPx(full)) return full;
  if (px >= textPx(pct)) return pct;
  return '';
}

function Bar({ title, segs }: { title: string; segs: Seg[] }) {
  const [box, W] = useWidth<HTMLDivElement>(280);
  const usable = W - 2 * (segs.length - 1);
  return (
    <div className="ins-phase-row">
      <span className="ins-phase-who">{title}</span>
      <div ref={box} className="ins-stack" role="img" aria-label={`${title}: ${segs.map((s) => `${s.label} ${percent(s.share)}`).join(', ')}`}>
        {segs.map((s) => (
          <span key={s.id} className={`ins-seg seg-${s.id}`} style={{ flexGrow: s.share * 1000 }} title={`${s.label} ${percent(s.share)}`}>
            {fitLabel(s, s.share * usable)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Seconds per month with an explicit sign, always two decimals ("-0.01", "+0.03", "0.00"); the column header carries the unit. */
export function trendText(msPerMonth: number | null): string {
  if (msPerMonth === null || !Number.isFinite(msPerMonth)) return '–';
  if (Math.abs(msPerMonth) < 5) return '0.00';
  return `${msPerMonth < 0 ? '-' : '+'}${(Math.abs(msPerMonth) / 1000).toFixed(2)}`;
}

const signedPoints = (d: number) => `${d >= 0 ? '+' : '-'}${Math.round(Math.abs(d) * 100)}`;

export function PhaseCard({ profile, event }: { profile: Profile; event: string }) {
  const { phases, reference } = profile;

  if (!phases)
    return (
      <section className="card ins-card" aria-label="Phases">
        <h3>Phases of your solves</h3>
        <p className="ins-empty muted">
          Cross, F2L, OLL and PLL splits come from solves that have moves: the virtual cube, a smart cube, or reconstructions
          loaded from the archive. Solve a few on the virtual cube and this fills in.
        </p>
      </section>
    );

  const share = (k: PhaseKey) => phases.share[k];
  const youSegs = segments(share('cross1'), share('f2l'), share('ll'), share('pll'));
  const refSegs = reference
    ? segments(reference.bracket.cross1 ?? 0, reference.bracket.f2l ?? 0, reference.bracket.ll ?? 0, reference.bracket.pll ?? 0)
    : null;
  // Four stretches that do not overlap, so shares add up to 100%: the same ones the bars show.
  const m = phases.meanMs;
  const t = phases.msPerMonth;
  const sub = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);
  const rows: Array<{ seg: Seg; mean: number; trend: number | null }> = [
    { seg: youSegs[0]!, mean: m.cross1, trend: t.cross1 },
    { seg: youSegs[1]!, mean: m.f2l - m.cross1, trend: sub(t.f2l, t.cross1) },
    { seg: youSegs[2]!, mean: m.ll - m.pll, trend: sub(t.ll, t.pll) },
    { seg: youSegs[3]!, mean: m.pll, trend: t.pll },
  ];
  return (
    <section className="card ins-card" aria-label="Phases">
      <header className="ins-card-head">
        <div>
          <h3>Phases of your solves</h3>
          <p className="muted">
            Median share of a solve, over {phases.n} reconstructed solves
            {reference ? `, against real solvers at your speed (${reference.label}, n=${reference.bracket.n})` : ''}.
          </p>
        </div>
      </header>

      {event === '333' && !reference && (
        <p className="muted ins-note">A 3×3 comparison group is unavailable; your own phase timing and trends remain shown.</p>
      )}

      <Bar title="You" segs={youSegs} />
      {reference && refSegs && <Bar title={reference.label} segs={refSegs} />}
      <ul className="ins-legend" aria-label="Phase colours">
        {youSegs.map((sg) => (
          <li key={sg.id}>
            <span className={`ins-seg-key seg-${sg.id}`} aria-hidden="true" />
            {sg.label}
          </li>
        ))}
      </ul>
      {event !== '333' && <p className="muted ins-note">The comparison covers 3x3 only.</p>}
      {reference && !reference.exact && (
        <p className="muted ins-note">Few solvers in the reference are as {phases.meanTotalMs > (reference.bracket.medianMs ?? 0) ? 'slow' : 'fast'} as you, so this is the nearest group with enough solves.</p>
      )}

      <div className="ins-table-wrap">
      <table className="ins-table">
        <thead>
          <tr>
            <th>Phase</th>
            <th>Mean time</th>
            <th>Share</th>
            {refSegs && <th>Ref.</th>}
            {refSegs && <th>Gap (pts)</th>}
            <th title="Change in seconds per month; negative is faster">Trend (s/mo)</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ seg, mean, trend }, i) => {
            const ref = refSegs?.[i];
            const diff = ref ? seg.share - ref.share : 0;
            return (
              <tr key={seg.id}>
                <td>{seg.label}</td>
                <td className="num">{formatMs(mean)}</td>
                <td className="num">{percent(seg.share)}</td>
                {ref && <td className="num">{percent(ref.share)}</td>}
                {ref && (
                  <td className={`num ${diff >= 0.04 ? 'bad' : diff <= -0.04 ? 'good' : ''}`}>
                    {Math.round(Math.abs(diff) * 100) === 0 ? '0' : signedPoints(diff)}
                  </td>
                )}
                <td className={`num ${trend === null ? '' : trend <= -150 ? 'good' : trend >= 150 ? 'bad' : ''}`}>{trendText(trend)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <p className="muted ins-note">Shares are of the whole solve and add up to 100%. Cross + first pair counts as one stretch.</p>

      <dl className="ins-facts">
        <div>
          <dt>Turns per second</dt>
          <dd>{Number.isFinite(phases.tps) ? phases.tps.toFixed(1) : '–'}</dd>
        </div>
        <div>
          <dt title="Gaps over 0.4 s between turns. Not known for archive reconstructions, whose move times are modelled.">Time spent pausing</dt>
          <dd className={phases.pauseShare === null ? 'na' : undefined} title={phases.pauseShare === null ? 'Not measured: needs solves with measured move times (virtual or smart cube); archive reconstructions only have modelled ones.' : undefined}>{phases.pauseShare === null ? '–' : percent(phases.pauseShare)}</dd>
        </div>
        <div>
          <dt>Mean solve</dt>
          <dd>{formatMs(phases.meanTotalMs)}</dd>
        </div>
      </dl>
      {phases.pauseShare === null && (
        <p className="muted ins-note">Pausing is not measured for archive reconstructions: their move times are modelled.</p>
      )}
    </section>
  );
}
