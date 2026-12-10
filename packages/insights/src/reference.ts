/** Optional phase-comparison benchmark data. The staged reference is empty until its source can be verified. */
import data from './reference.json' with { type: 'json' };
import type { PhaseKey, PhaseSummary } from './phases.js';
import { PHASE_LABELS } from './phases.js';

export interface ReferenceBracket {
  fromS: number;
  /** Null for the open-ended last bracket. */
  toS: number | null;
  n: number;
  medianMs: number | null;
  cross1: number | null;
  f2l: number | null;
  ll: number | null;
  pll: number | null;
  pllN: number;
}

export const REFERENCE_BRACKETS: readonly ReferenceBracket[] = data.brackets as ReferenceBracket[];

/** A bracket needs this many solves before it is used as "cubers at your speed". */
export const MIN_REFERENCE_N = 10;

export const bracketLabel = (b: Pick<ReferenceBracket, 'fromS' | 'toS'>): string =>
  b.fromS === 0 ? `sub-${b.toS}` : b.toS === null ? `${b.fromS}+ s` : `${b.fromS}-${b.toS} s`;

export interface ReferenceMatch {
  bracket: ReferenceBracket;
  label: string;
  /** False when your speed's own bracket is too thin and the nearest well-sampled one stands in. */
  exact: boolean;
}

/** The bracket for a typical solve time, or the nearest one with enough solves. Null if none qualifies. */
export function referenceFor(typicalMs: number, brackets: readonly ReferenceBracket[] = REFERENCE_BRACKETS): ReferenceMatch | null {
  if (!Number.isFinite(typicalMs)) return null;
  const s = typicalMs / 1000;
  const own = brackets.findIndex((b) => s >= b.fromS && (b.toS === null || s < b.toS));
  if (own < 0) return null;
  const ok = (b: ReferenceBracket) => b.n >= MIN_REFERENCE_N;
  let pick = own;
  if (!ok(brackets[own]!)) {
    let best = -1;
    brackets.forEach((b, i) => {
      if (ok(b) && (best < 0 || Math.abs(i - own) < Math.abs(best - own))) best = i;
    });
    if (best < 0) return null;
    pick = best;
  }
  const bracket = brackets[pick]!;
  return { bracket, label: bracketLabel(bracket), exact: pick === own };
}

export interface PhaseComparison {
  key: PhaseKey;
  label: string;
  you: number;
  reference: number;
  /** you - reference, in share points (0.05 = 5 points). */
  diff: number;
}

/** Cross + first pair, F2L, last layer and PLL: the phases the reference has. */
export const COMPARED: readonly PhaseKey[] = ['cross1', 'f2l', 'll', 'pll'];

export function comparePhases(summary: PhaseSummary, match: ReferenceMatch): PhaseComparison[] {
  return COMPARED.flatMap((key) => {
    const ref = match.bracket[key as 'cross1' | 'f2l' | 'll' | 'pll'];
    if (ref === null) return [];
    return [{ key, label: PHASE_LABELS[key], you: summary.share[key], reference: ref, diff: summary.share[key] - ref }];
  });
}
