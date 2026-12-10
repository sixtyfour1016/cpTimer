import type { Ctx, InsightSolve, WrittenInsight } from './types.js';
import { consistency, overview, type Consistency, type Overview } from './overview.js';
import { buckets, improvement, rollingTrend, type Bucket, type Improvement, type Trend } from './progress.js';
import { byTimeOfDay, byWeekday, type Slice } from './timeOfDay.js';
import { summarizePhases, type PhaseSummary } from './phases.js';
import { comparePhases, referenceFor, type PhaseComparison, type ReferenceMatch } from './reference.js';
import { writtenInsights } from './written.js';

export interface Profile {
  overview: Overview;
  consistency: Consistency;
  improvement: Improvement | null;
  trend: Trend;
  daily: Bucket[];
  weekly: Bucket[];
  monthly: Bucket[];
  timeOfDay: Slice[];
  weekday: Slice[];
  phases: PhaseSummary | null;
  reference: ReferenceMatch | null;
  comparison: PhaseComparison[] | null;
  insights: WrittenInsight[];
}

/**
 * Everything the insights page shows for one event's solves. The reference
 * comparison only applies to 3x3 (`event` '333'), the event the reference was built from.
 */
export function buildProfile(solves: readonly InsightSolve[], event: string, ctx: Ctx): Profile {
  const ov = overview(solves, ctx);
  const cons = consistency(solves);
  const imp = improvement(solves, ctx.now);
  const tod = byTimeOfDay(solves, ctx);
  const dow = byWeekday(solves, ctx);
  const phases = summarizePhases(solves);
  // Match on the reconstructed solves' own typical time: those are the ones being compared.
  const reference = event === '333' && phases ? referenceFor(phases.meanTotalMs) : null;
  const comparison = phases && reference ? comparePhases(phases, reference) : null;
  return {
    overview: ov,
    consistency: cons,
    improvement: imp,
    trend: rollingTrend(solves),
    daily: buckets(solves, 'day', ctx),
    weekly: buckets(solves, 'week', ctx),
    monthly: buckets(solves, 'month', ctx),
    timeOfDay: tod,
    weekday: dow,
    phases,
    reference,
    comparison,
    insights: writtenInsights({
      overview: ov,
      consistency: cons,
      improvement: imp,
      timeOfDay: tod,
      weekday: dow,
      phases,
      comparison,
      reference,
    }),
  };
}
