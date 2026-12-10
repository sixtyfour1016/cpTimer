import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MIN,
  MIN_REFERENCE_N,
  REFERENCE_BRACKETS,
  buildProfile,
  buckets,
  byTimeOfDay,
  byWeekday,
  comparePhases,
  consistency,
  improvement,
  percentFine,
  deltaLabel,
  overview,
  referenceFor,
  rollingTrend,
  streaks,
  summarizePhases,
  writtenInsights,
  type InsightSolve,
  type PhaseTimes,
} from '../src/index.js';

const DAY = 86_400_000;
/** 2025-03-03 is a Monday. */
const MON = Date.UTC(2025, 2, 3);
const ctx = { now: MON + 40 * DAY, tzOffsetMin: 0 };

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let n = 0;
const solve = (finishedAt: number, timeMs: number, extra: Partial<InsightSolve> = {}): InsightSolve => ({
  id: `s${n++}`,
  timeMs,
  penalty: 'OK',
  finishedAt,
  ...extra,
});

/** `count` solves, `perDay` per day from day 0, times falling linearly with noise. */
function series(count: number, perDay: number, start = 12_000, end = 9_000, hour = 10): InsightSolve[] {
  const r = rng(7);
  return Array.from({ length: count }, (_, i) => {
    const day = Math.floor(i / perDay);
    const base = start + ((end - start) * i) / (count - 1);
    return solve(MON + day * DAY + hour * 3_600_000 + (i % perDay) * 60_000, Math.round(base + (r() - 0.5) * 1000));
  });
}

const phases = (total: number, share: Partial<Record<'cross1' | 'f2l' | 'pll', number>> = {}): PhaseTimes => {
  const f2l = total * (share.f2l ?? 0.6);
  const pll = total * (share.pll ?? 0.2);
  return {
    totalMs: total,
    crossMs: total * 0.1,
    crossPlusOneMs: total * (share.cross1 ?? 0.23),
    f2lMs: f2l,
    llMs: total - f2l,
    ollMs: total - f2l - pll,
    pllMs: pll,
    pauseMs: total * 0.15,
    moveCount: Math.round((total / 1000) * 5),
  };
};

describe('overview', () => {
  it('counts penalties, time spent, days and PBs', () => {
    const s = [
      solve(MON, 10_000),
      solve(MON + 1000, 9_000, { penalty: '+2' }),
      solve(MON + 2000, 8_000, { penalty: 'DNF' }),
      solve(MON + DAY, 7_000),
      solve(MON + 2 * DAY, 12_000),
    ];
    const o = overview(s, ctx);
    expect(o.count).toBe(5);
    expect(o.dnfCount).toBe(1);
    expect(o.plus2Count).toBe(1);
    expect(o.dnfRate).toBeCloseTo(0.2);
    expect(o.totalSolvingMs).toBe(46_000);
    expect(o.activeDays).toBe(3);
    expect(o.pbs[0]).toMatchObject({ label: 'Single', ms: 7_000, at: MON + DAY });
    // ao5 drops the best (7 s) and the DNF: (10 + 11 + 12) / 3.
    expect(o.pbs.find((p) => p.label === 'ao5')!.ms).toBeCloseTo(11_000);
    expect(o.pbs.find((p) => p.label === 'ao12')!.ms).toBeNaN();
  });

  it('streaks: alive through yesterday, dead after a gap', () => {
    expect(streaks([1, 2, 3, 5, 6], 6)).toEqual({ current: 2, longest: 3 });
    expect(streaks([1, 2, 3, 5, 6], 7)).toEqual({ current: 2, longest: 3 });
    expect(streaks([1, 2, 3, 5, 6], 8)).toEqual({ current: 0, longest: 3 });
    expect(streaks([], 8)).toEqual({ current: 0, longest: 0 });
  });

  it('cuts days in the given time zone', () => {
    const late = solve(MON + 23 * 3_600_000, 9_000); // 23:00 UTC = next day at UTC+2
    expect(overview([late, solve(MON + DAY + 3_600_000, 9_000)], { now: ctx.now, tzOffsetMin: 120 }).activeDays).toBe(1);
    expect(overview([late, solve(MON + DAY + 3_600_000, 9_000)], ctx).activeDays).toBe(2);
  });
});

describe('progress', () => {
  it('buckets by day, Monday week and month', () => {
    const s = [solve(MON + 3_600_000, 10_000), solve(MON + 2 * DAY, 8_000), solve(MON + 6 * DAY, 6_000), solve(MON + 7 * DAY, 9_000)];
    expect(buckets(s, 'day', ctx)).toHaveLength(4);
    const weeks = buckets(s, 'week', ctx);
    expect(weeks.map((w) => w.count)).toEqual([3, 1]);
    expect(weeks[0]).toMatchObject({ startAt: MON, mean: 8_000, median: 8_000, best: 6_000 });
    expect(buckets(s, 'month', ctx).map((m) => m.count)).toEqual([4]);
  });

  it('measures improvement and drops it without enough data', () => {
    const imp = improvement(series(200, 4), MON + 60 * DAY)!;
    expect(imp.n).toBe(200);
    // 3 s over 50 days = 1.8 s per 30 days
    expect(imp.msPerMonth).toBeLessThan(-1500);
    expect(imp.msPerMonth).toBeGreaterThan(-2100);
    expect(imp.msPer100).toBeLessThan(0);
    expect(improvement(series(20, 4), MON + 60 * DAY)).toBeNull();
    expect(improvement(series(40, 20), MON + 60 * DAY)).toBeNull(); // two days
  });

  it('rolling trend falls with the times and is thinned', () => {
    const t = rollingTrend(series(300, 4), 50);
    expect(t.n).toBe(100);
    expect(t.points.length).toBeLessThanOrEqual(51);
    expect(t.points[0]!.ms).toBeGreaterThan(t.points.at(-1)!.ms);
    expect(rollingTrend(series(5, 1)).points).toEqual([]);
  });
});

describe('consistency', () => {
  it('is high for tight times and low for wild ones', () => {
    const tight = Array.from({ length: 50 }, (_, i) => solve(MON + i * 1000, 10_000 + (i % 5) * 100));
    const wild = Array.from({ length: 50 }, (_, i) => solve(MON + i * 1000, i % 2 ? 6_000 : 16_000));
    expect(consistency(tight).within10).toBe(1);
    expect(consistency(wild).within10).toBe(0);
    expect(consistency(wild).cv).toBeGreaterThan(0.4);
  });
});

describe('time of day and weekday', () => {
  // 120 solves, a day apart-ish; late-evening ones are 1 s slower than the rest.
  const mixed = Array.from({ length: 120 }, (_, i) => {
    const evening = i % 2 === 1;
    return solve(MON + Math.floor(i / 2) * DAY + (evening ? 21 : 9) * 3_600_000, 10_000 + (evening ? 1000 : 0));
  });

  it('bands solves and compares them with their neighbours', () => {
    const bands = byTimeOfDay(mixed, ctx);
    expect(bands[2]!.count).toBe(60); // 08-12
    expect(bands[5]!.count).toBe(60); // 20-24
    expect(bands[5]!.deltaMs).toBeGreaterThan(900);
    expect(bands[2]!.deltaMs).toBeLessThan(-900);
    expect(bands[0]!.count).toBe(0);
    expect(bands[0]!.mean).toBeNaN();
  });

  it('is not fooled by improvement: a band used only lately is not "faster" for that', () => {
    const early = Array.from({ length: 100 }, (_, i) => solve(MON + i * 3_600_000 * 24 + 9 * 3_600_000, 14_000 - i * 10));
    const late = Array.from({ length: 100 }, (_, i) => solve(MON + (100 + i) * DAY + 21 * 3_600_000, 12_000 - i * 10));
    const bands = byTimeOfDay([...early, ...late], ctx);
    expect(Math.abs(bands[5]!.deltaMs)).toBeLessThan(150);
    expect(Math.abs(bands[2]!.deltaMs)).toBeLessThan(150);
  });

  it('weekdays start at Sunday = 0', () => {
    const w = byWeekday([solve(MON + 100, 9_000), solve(MON + 5 * DAY, 9_000)], ctx);
    expect(w[1]!.count).toBe(1); // Monday
    expect(w[6]!.count).toBe(1); // Saturday
  });

  it('writes a time-of-day insight with its number, and only with enough solves', () => {
    const p = buildProfile(mixed, '222', ctx);
    const slow = p.insights.find((i) => i.id === 'tod-slow')!;
    expect(slow.tone).toBe('weakness');
    expect(slow.title).toContain('20:00-24:00');
    expect(slow.title).toMatch(/slower/);
    const thin = buildProfile(mixed.slice(0, 2 * (MIN.perBand - 1)), '222', ctx);
    expect(thin.insights.some((i) => i.id.startsWith('tod-'))).toBe(false);
  });
});

describe('phases and reference', () => {
  const phased = (total: number, share = {}, count = 30) =>
    Array.from({ length: count }, (_, i) => solve(MON + i * DAY, total, { phases: phases(total, share) }));

  it('stages no external benchmark data until the aggregate source is verified', () => {
    expect(statSync(new URL('../src/reference.json', import.meta.url)).size).toBeLessThan(50_000);
    expect(REFERENCE_BRACKETS).toEqual([]);
    expect(referenceFor(6_500)).toBeNull();
  });

  it('picks the own bracket, or the nearest with enough solves, when a caller supplies validated data', () => {
    const brackets = [
      { fromS: 0, toS: 5, n: 62, medianMs: 4360, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 51 },
      { fromS: 5, toS: 6, n: 82, medianMs: 5565, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 77 },
      { fromS: 6, toS: 7, n: 75, medianMs: 6530, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 71 },
      { fromS: 7, toS: 8, n: 50, medianMs: 7450, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 48 },
      { fromS: 8, toS: 10, n: 52, medianMs: 8865, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 51 },
      { fromS: 10, toS: 12, n: 15, medianMs: 10480, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 15 },
      { fromS: 12, toS: 15, n: 2, medianMs: 13785, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 2 },
      { fromS: 15, toS: 20, n: 4, medianMs: 16495, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 4 },
      { fromS: 20, toS: null, n: 0, medianMs: null, cross1: null, f2l: null, ll: null, pll: null, pllN: 0 },
    ];
    const own = referenceFor(6_500, brackets)!;
    expect(own.exact).toBe(true);
    expect(own.bracket.fromS).toBe(6);
    const slow = referenceFor(30_000, brackets)!;
    expect(slow.exact).toBe(false);
    expect(slow.bracket.n).toBeGreaterThanOrEqual(MIN_REFERENCE_N);
    expect(referenceFor(NaN)).toBeNull();
  });

  it('summarises phases from solves that have them only', () => {
    expect(summarizePhases(series(10, 2))).toBeNull();
    const s = summarizePhases([...phased(10_000, { f2l: 0.7 }), solve(MON, 9_000)])!;
    expect(s.n).toBe(30);
    expect(s.share.f2l).toBeCloseTo(0.7);
    expect(s.share.pll).toBeCloseTo(0.2);
    expect(s.pauseShare).toBeCloseTo(0.15);
    expect(s.tps).toBeCloseTo(5);
    expect(s.meanTotalMs).toBe(10_000);
  });

  it('ignores implausible turns-per-second', () => {
    const s = summarizePhases(Array.from({ length: 30 }, (_, i) => solve(MON + i * DAY, 10_000, { phases: { ...phases(10_000), moveCount: 400 } })))!;
    expect(Number.isNaN(s.tps)).toBe(true); // 40 tps everywhere: no claim
    const written = buildProfile(Array.from({ length: 30 }, (_, i) => solve(MON + i * DAY, 10_000, { phases: { ...phases(10_000), moveCount: 400 } })), '333', ctx).insights;
    expect(written.some((i) => i.id === 'tps')).toBe(false);
  });

  it('formats rates and bar labels without misleading zeros or signs', () => {
    expect(percentFine(1 / 611)).toBe('0.2%');
    expect(percentFine(0)).toBe('0%');
    expect(percentFine(0.25)).toBe('25%');
    expect(percentFine(0.00001)).toBe('<0.1%');
    expect(deltaLabel(-180)).toBe('↑0.18'); // faster: bar up
    expect(deltaLabel(350)).toBe('↓0.35'); // slower: bar down
  });

  it('fits improvement over the whole history, whatever the clock says', () => {
    const s = series(200, 4);
    expect(improvement(s, MON + 60 * DAY)).toEqual(improvement(s, MON + 500 * DAY));
  });

  it('leaves pauses out when move times are modelled', () => {
    const modelled = Array.from({ length: 30 }, (_, i) => {
      const { pauseMs: _unused, ...rest } = phases(6_500);
      return solve(MON + i * DAY, 6_500, { phases: rest });
    });
    const s = summarizePhases(modelled)!;
    expect(s.pauseShare).toBeNull();
    expect(buildProfile(modelled, '333', ctx).insights.some((i) => i.id.startsWith('pauses-'))).toBe(false);
  });

  it('keeps personal phase insights when the staged benchmark is unavailable and accepts explicit verified data', () => {
    const solves = phased(6_500, { f2l: 0.75 });
    const p = buildProfile(solves, '333', ctx);
    expect(p.reference).toBeNull();
    expect(p.comparison).toBeNull();
    expect(p.phases?.share.f2l).toBeCloseTo(0.75);
    expect(p.insights.some((i) => i.id === 'phase-f2l-weak')).toBe(false);

    const brackets = [
      { fromS: 6, toS: 7, n: 75, medianMs: 6530, cross1: 0.24, f2l: 0.62, ll: 0.38, pll: 0.23, pllN: 71 },
    ];
    const match = referenceFor(6_500, brackets)!;
    const comparison = comparePhases(p.phases!, match);
    const f2l = comparison.find((c) => c.key === 'f2l')!;
    expect(f2l.you).toBeCloseTo(0.75);
    expect(f2l.diff).toBeGreaterThan(0.1);
    const weak = writtenInsights({
      overview: p.overview,
      consistency: p.consistency,
      improvement: p.improvement,
      timeOfDay: p.timeOfDay,
      weekday: p.weekday,
      phases: p.phases,
      comparison,
      reference: match,
    }).find((i) => i.id === 'phase-f2l-weak')!;
    expect(weak.tone).toBe('weakness');
    expect(weak.detail).toContain('75%');
    expect(weak.detail).toContain(`${Math.round(f2l.reference * 100)}%`);
    expect(weak.detail).toContain('n=75');
    // Non-3x3 events never use the 3x3 comparison data.
    expect(buildProfile(solves, '222', ctx).comparison).toBeNull();
    // Too few reconstructed solves: no phase rule.
    const few = buildProfile(phased(6_500, { f2l: 0.75 }, MIN.phaseSolves - 1), '333', ctx);
    expect(few.insights.some((i) => i.id.startsWith('phase-'))).toBe(false);
    // Matching the reference: a strength or nothing, never a weakness.
    const even = buildProfile(phased(6_500, { f2l: 0.588, pll: 0.21, cross1: 0.227 }), '333', ctx);
    const evenComparison = comparePhases(even.phases!, match);
    const evenWritten = writtenInsights({
      overview: even.overview,
      consistency: even.consistency,
      improvement: even.improvement,
      timeOfDay: even.timeOfDay,
      weekday: even.weekday,
      phases: even.phases,
      comparison: evenComparison,
      reference: match,
    });
    expect(evenWritten.some((i) => i.tone === 'weakness' && i.id.startsWith('phase-'))).toBe(false);
    expect(evenComparison.map((c) => c.key)).toEqual(['cross1', 'f2l', 'll', 'pll']);
  });
});

describe('written insights', () => {
  it('says nothing on an empty or tiny history, and builds on a real one', () => {
    expect(buildProfile([], '333', ctx).insights).toEqual([]);
    expect(buildProfile(series(5, 1), '333', ctx).insights).toEqual([]);
    const p = buildProfile(series(200, 4), '333', ctx);
    const imp = p.insights.find((i) => i.id === 'improving')!;
    expect(imp.tone).toBe('strength');
    expect(imp.title).toMatch(/^Improving \d\.\d\d s per month$/);
    for (const i of p.insights) expect(i.detail).toMatch(/\d/);
  });

  it('flags DNFs only with enough solves', () => {
    const many = series(100, 4).map((s, i) => (i % 8 === 0 ? { ...s, penalty: 'DNF' as const } : s));
    expect(buildProfile(many, '333', ctx).insights.some((i) => i.id === 'dnf-high')).toBe(true);
    expect(buildProfile(many.slice(0, 40), '333', ctx).insights.some((i) => i.id === 'dnf-high')).toBe(false);
  });

  it('is deterministic', () => {
    const s = series(150, 3);
    expect(buildProfile(s, '333', ctx)).toEqual(buildProfile([...s].reverse(), '333', ctx));
  });
});
