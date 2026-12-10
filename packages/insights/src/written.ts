/**
 * Strengths and weaknesses in plain words. Every item is produced by a fixed
 * rule from numbers computed elsewhere in this package, quotes the number it
 * rests on, and is skipped when there is too little data (see MIN below).
 */
import type { Consistency, Overview } from './overview.js';
import type { Improvement } from './progress.js';
import type { Slice } from './timeOfDay.js';
import type { PhaseSummary } from './phases.js';
import { PHASE_LABELS } from './phases.js';
import type { PhaseComparison, ReferenceMatch } from './reference.js';
import type { WrittenInsight } from './types.js';
import { WEEKDAYS, bandLabel } from './timeOfDay.js';
import { percent, seconds } from './util.js';

/** Minimum data for each rule. A rule below its minimum says nothing. */
export const MIN = {
  /** Consistency, DNF rate. */
  solvesForRates: 30,
  /** DNF rate needs more, a single DNF in 30 is noise. */
  solvesForDnf: 50,
  /** Solves in a time band / weekday before it can be called faster or slower, and bands needed. */
  perBand: 30,
  perWeekday: 20,
  slicesNeeded: 2,
  /** Solves with phases for phase rules. */
  phaseSolves: 20,
  /** Streak in days worth mentioning. */
  streakDays: 3,
} as const;

/** Share points a phase must differ from the reference to be called a strength or weakness. */
export const PHASE_GAP = 0.04;
/** A time-of-day or weekday gap must be at least this share of your median (and 150 ms). */
export const SLICE_GAP = 0.02;

export interface WrittenInput {
  overview: Overview;
  consistency: Consistency;
  improvement: Improvement | null;
  timeOfDay: readonly Slice[];
  weekday: readonly Slice[];
  phases: PhaseSummary | null;
  comparison: readonly PhaseComparison[] | null;
  reference: ReferenceMatch | null;
}

const signed = (ms: number) => seconds(ms);

export function writtenInsights(x: WrittenInput): WrittenInsight[] {
  const out: WrittenInsight[] = [];
  const push = (id: string, tone: WrittenInsight['tone'], title: string, detail: string) =>
    out.push({ id, tone, title, detail });
  const { overview: o, consistency: c } = x;
  const med = o.median;

  // ---- progress
  const imp = x.improvement;
  if (imp && Number.isFinite(med)) {
    const per = Math.abs(imp.msPerMonth);
    const basis = `from ${imp.n} solves over ${Math.round(imp.spanDays)} days`;
    if (imp.msPerMonth <= -0.02 * med)
      push('improving', 'strength', `Improving ${seconds(per)} per month`, `A robust fit of your times falls by ${seconds(per)} every 30 days, ${basis}.`);
    else if (imp.msPerMonth >= 0.02 * med)
      push('slowing', 'weakness', `Getting slower: ${seconds(per)} per month`, `A robust fit of your times rises by ${seconds(per)} every 30 days, ${basis}. Fatigue, a new method or a different cube can all do this.`);
    else
      push('steady', 'info', 'Holding steady', `Your typical time moves by under 2% a month (${signed(per)}), ${basis}.`);
  }

  // ---- consistency
  if (c.n >= MIN.solvesForRates && Number.isFinite(c.within10)) {
    const detail = `${percent(c.within10)} of your last ${c.n} solves land within 10% of your median (${seconds(med)}); the standard deviation is ${seconds(c.stdDevMs)} (${percent(c.cv)} of the mean).`;
    if (c.within10 >= 0.6) push('consistent', 'strength', 'Very consistent', detail);
    else if (c.within10 <= 0.35) push('inconsistent', 'weakness', 'Your times swing a lot', detail);
  }

  // ---- penalties
  if (o.count >= MIN.solvesForDnf) {
    if (o.dnfRate >= 0.08)
      push('dnf-high', 'weakness', `${percent(o.dnfRate)} of your solves are DNF`, `${o.dnfCount} of ${o.count} solves did not count. Slowing down a touch before the last layer usually costs less than a DNF.`);
    else if (o.dnfRate <= 0.01)
      push('dnf-low', 'strength', 'Almost no DNFs', `${o.dnfCount} DNF in ${o.count} solves.`);
  }

  // ---- time of day and weekday
  const gap = Math.max(150, SLICE_GAP * (Number.isFinite(med) ? med : 0));
  const extremes = (slices: readonly Slice[], min: number, name: (k: number) => string, id: string, unit: string) => {
    const ok = slices.filter((s) => s.count >= min && Number.isFinite(s.deltaMs));
    if (ok.length < MIN.slicesNeeded) return;
    const worst = ok.reduce((a, b) => (b.deltaMs > a.deltaMs ? b : a));
    const best = ok.reduce((a, b) => (b.deltaMs < a.deltaMs ? b : a));
    if (worst.deltaMs >= gap)
      push(`${id}-slow`, 'weakness', `You are ${seconds(worst.deltaMs)} slower ${unit} ${name(worst.key)}`, `Over ${worst.count} solves then, you are ${seconds(worst.deltaMs)} slower than the solves around them (mean ${seconds(worst.mean)}).`);
    if (best.deltaMs <= -gap)
      push(`${id}-fast`, 'strength', `You are ${seconds(best.deltaMs)} faster ${unit} ${name(best.key)}`, `Over ${best.count} solves then, you are ${seconds(best.deltaMs)} faster than the solves around them (mean ${seconds(best.mean)}).`);
  };
  extremes(x.timeOfDay, MIN.perBand, bandLabel, 'tod', 'between');
  extremes(x.weekday, MIN.perWeekday, (k) => `${WEEKDAYS[k]}s`, 'dow', 'on');

  // ---- phases against cubers at your speed
  const ph = x.phases;
  if (ph && ph.n >= MIN.phaseSolves && x.comparison && x.reference) {
    const r = x.reference;
    const who = `cubers at your speed (${r.exact ? '' : 'nearest group with enough solves: '}${r.label}, n=${r.bracket.n})`;
    for (const k of x.comparison) {
      const name = k.key === 'cross1' ? 'cross and first pair' : PHASE_LABELS[k.key];
      const text = `Your ${name} takes ${percent(k.you)} of your solve; ${who} take ${percent(k.reference)}.`;
      if (k.diff >= PHASE_GAP)
        push(`phase-${k.key}-weak`, 'weakness', `${PHASE_LABELS[k.key]} is where your time goes`, `${text} That is ${Math.round(k.diff * 100)} points more (from ${ph.n} reconstructed solves).`);
      else if (k.diff <= -PHASE_GAP)
        push(`phase-${k.key}-strong`, 'strength', `${PHASE_LABELS[k.key]} is a strong phase`, `${text} That is ${Math.round(-k.diff * 100)} points less (from ${ph.n} reconstructed solves).`);
    }
  }
  if (ph && ph.n >= MIN.phaseSolves) {
    if (ph.pauseShare === null) {
      // Move times are modelled, so there is nothing to say about pauses.
    } else if (ph.pauseShare >= 0.25)
      push('pauses-high', 'weakness', `${percent(ph.pauseShare)} of a solve is pausing`, `Typically a quarter or more of each solve is gaps over 0.4 s between turns (median over ${ph.n} reconstructed solves). That is recognition and look-ahead time, not finger speed.`);
    else if (ph.pauseShare <= 0.1)
      push('pauses-low', 'strength', 'You rarely stop turning', `Only ${percent(ph.pauseShare)} of a typical solve is gaps over 0.4 s between turns (median over ${ph.n} reconstructed solves).`);
    if (Number.isFinite(ph.tps)) push('tps', 'info', `${ph.tps.toFixed(1)} turns per second`, `Median over ${ph.n} reconstructed solves, counting the whole solve${ph.pauseShare === null ? '' : ' with pauses'}.`);

    // The phase moving fastest, if any moves enough to mean something.
    const trends = (['cross', 'f2l', 'oll', 'pll'] as const).flatMap((k) => {
      const m = ph.msPerMonth[k];
      return m === null ? [] : [{ k, m }];
    });
    const best = trends.reduce<(typeof trends)[number] | null>((a, b) => (a === null || b.m < a.m ? b : a), null);
    if (best && best.m <= -150)
      push('phase-trend-fast', 'strength', `${PHASE_LABELS[best.k]} is getting faster`, `${PHASE_LABELS[best.k]} drops ${seconds(-best.m)} per month over ${ph.n} reconstructed solves.`);
    const worst = trends.reduce<(typeof trends)[number] | null>((a, b) => (a === null || b.m > a.m ? b : a), null);
    if (worst && worst.m >= 150)
      push('phase-trend-slow', 'weakness', `${PHASE_LABELS[worst.k]} is getting slower`, `${PHASE_LABELS[worst.k]} grows ${seconds(worst.m)} per month over ${ph.n} reconstructed solves.`);
  }

  // ---- habit
  if (o.currentStreak >= MIN.streakDays)
    push('streak', 'info', `${o.currentStreak}-day streak`, `You have solved on ${o.currentStreak} days in a row (your longest is ${o.longestStreak}).`);

  return out;
}
