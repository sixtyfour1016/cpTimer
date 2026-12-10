/**
 * Per-case statistics over everything the trainer has seen (solves and
 * drills), the user's alg sheet, and a ranking of weak cases with plain
 * reasons, each tied to a number.
 */
import { algKey } from './alg-key.js';
import { caseById, casesOf, type CaseSet } from './library.js';
import { turnCount } from './metric.js';
import type { CaseObservation } from './observe.js';

export interface CaseRecord extends CaseObservation {
  /** When it happened, epoch ms. */
  at: number;
  source: 'solve' | 'drill';
}

export interface CaseStats {
  caseId: string;
  count: number;
  /** Medians: one slow solve should not label a case weak. NaN when no record had real times. */
  recognitionMs: number;
  executionMs: number;
  moveCount: number;
  twoLookCount: number;
  /** Algorithms used, most used first. */
  algs: { alg: string; count: number }[];
  lastAt: number;
}

export type CaseStatus = 'not-learned' | 'learning' | 'learned';

/** The user's own entry for a case. */
export interface SheetEntry {
  caseId: string;
  status?: CaseStatus;
  /** The algorithm the user uses; the library's reference when unset. */
  alg?: string;
  /** Warnings the user chose to ignore for this case, like suppressing a lint. */
  ignored?: WarningKind[];
}

/** What a warning is about. Status warnings come from the user's own marks and cannot be ignored. */
export type WarningKind = 'not-learned' | 'learning' | 'two-look' | 'recognition' | 'execution' | 'moves';

export const IGNORABLE: ReadonlySet<WarningKind> = new Set(['two-look', 'recognition', 'execution', 'moves']);

export interface Warning {
  kind: WarningKind;
  message: string;
  /** How much it adds to the case's weakness. */
  score: number;
}

export interface Weakness {
  caseId: string;
  /** Sum of the active warnings' scores. */
  score: number;
  /** Active warnings, worst first. */
  warnings: Warning[];
  /** Warnings that would fire but the user ignored for this case. */
  ignored: Warning[];
}

export function median(xs: readonly number[]): number {
  const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return NaN;
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

export function caseStats(records: readonly CaseRecord[]): Map<string, CaseStats> {
  const groups = new Map<string, CaseRecord[]>();
  for (const r of records) groups.set(r.caseId, [...(groups.get(r.caseId) ?? []), r]);
  const out = new Map<string, CaseStats>();
  for (const [caseId, rs] of groups) {
    // Grouped by algKey (end rotations ignored); shown as the most common spelling.
    const groups = new Map<string, Map<string, number>>();
    for (const r of rs) {
      if (!r.alg) continue;
      const k = algKey(r.alg);
      const spellings = groups.get(k) ?? new Map<string, number>();
      spellings.set(r.alg, (spellings.get(r.alg) ?? 0) + 1);
      groups.set(k, spellings);
    }
    const algs = new Map<string, number>();
    for (const sp of groups.values()) {
      const best = [...sp].sort((a, b) => b[1] - a[1])[0]![0];
      algs.set(best, [...sp.values()].reduce((n, c) => n + c, 0));
    }
    out.set(caseId, {
      caseId,
      count: rs.length,
      recognitionMs: median(rs.map((r) => r.recognitionMs)),
      executionMs: median(rs.map((r) => r.executionMs)),
      moveCount: median(rs.map((r) => r.moveCount)),
      twoLookCount: rs.filter((r) => r.twoLook).length,
      algs: [...algs].map(([alg, count]) => ({ alg, count })).sort((a, b) => b.count - a.count),
      lastAt: Math.max(...rs.map((r) => r.at)),
    });
  }
  return out;
}

const s2 = (ms: number) => (ms / 1000).toFixed(2);

/** The set's typical recognition and execution: the median over its cases. */
export function baseline(set: CaseSet, stats: ReadonlyMap<string, CaseStats>) {
  const seen = casesOf(set).flatMap((c) => stats.get(c.id) ?? []);
  return {
    recognitionMs: median(seen.map((s) => s.recognitionMs)),
    executionMs: median(seen.map((s) => s.executionMs)),
  };
}

/** Every warning that applies to a case, ignored or not, worst first. */
export function caseWarnings(
  set: CaseSet,
  caseId: string,
  stats: ReadonlyMap<string, CaseStats>,
  entry: SheetEntry | undefined,
  base = baseline(set, stats),
): Warning[] {
  const label = set.toUpperCase();
  const st = stats.get(caseId);
  const out: Warning[] = [];
  if (entry?.status === 'not-learned') out.push({ kind: 'not-learned', message: 'Marked as not learned', score: 3 });
  else if (entry?.status === 'learning') out.push({ kind: 'learning', message: 'Still learning', score: 1.5 });
  if (st) {
    if (st.twoLookCount > 0) {
      out.push({
        kind: 'two-look',
        message: `Solved in two looks ${st.twoLookCount} of ${st.count} times: learn the 1-look algorithm`,
        score: 2 * (st.twoLookCount / st.count),
      });
    }
    if (base.recognitionMs > 0 && st.recognitionMs > 1.5 * base.recognitionMs && st.recognitionMs > 250) {
      out.push({
        kind: 'recognition',
        message: `Recognition ${s2(st.recognitionMs)} s; your ${label} median is ${s2(base.recognitionMs)} s`,
        score: st.recognitionMs / base.recognitionMs - 1,
      });
    }
    if (base.executionMs > 0 && st.executionMs > 1.35 * base.executionMs) {
      out.push({
        kind: 'execution',
        message: `Execution ${s2(st.executionMs)} s; your ${label} median is ${s2(base.executionMs)} s`,
        score: st.executionMs / base.executionMs - 1,
      });
    }
    const ref = turnCount(entry?.alg ?? caseById(caseId)!.alg);
    if (st.twoLookCount < st.count && st.moveCount > ref + 3) {
      out.push({
        kind: 'moves',
        message: `You turn ${Math.round(st.moveCount)} moves here; ${entry?.alg ? 'your sheet alg' : 'a standard alg'} takes ${ref}`,
        score: 1,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Cases worth drilling, weakest first. Every score comes from warnings tied
 * to a number; warnings the user ignored for a case do not count, and cases
 * with nothing active against them are left out.
 */
export function rankWeak(
  set: CaseSet,
  stats: ReadonlyMap<string, CaseStats>,
  sheet: ReadonlyMap<string, SheetEntry>,
): Weakness[] {
  const base = baseline(set, stats);
  const out: Weakness[] = [];
  for (const def of casesOf(set)) {
    const entry = sheet.get(def.id);
    const all = caseWarnings(set, def.id, stats, entry, base);
    const off = (w: Warning) => IGNORABLE.has(w.kind) && (entry?.ignored ?? []).includes(w.kind);
    const warnings = all.filter((w) => !off(w));
    const score = warnings.reduce((n, w) => n + w.score, 0);
    if (score > 0) out.push({ caseId: def.id, score, warnings, ignored: all.filter(off) });
  }
  return out.sort((a, b) => b.score - a.score);
}
