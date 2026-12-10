/**
 * "What went wrong": findings ranked by estimated time lost, from a solve's
 * timed moves and CFOP step splits. Deterministic; every finding is tied to a
 * measured number and a time range the UI can jump the replay to. When the
 * data supports nothing, the result says so rather than inventing a problem.
 *
 * Costs are estimates: time beyond what a reasonable solve spends on the same
 * thing (a fixed allowance for a pause, the move count of a standard
 * algorithm, the solver's own pace per move).
 */
import type { SolveRecord, TimedMove } from '@cube/contracts';
import { OLL_ALGS, PLL_ALGS, formatMove, isRotation, parseAlg } from '@cube/engine';
import { stepLabel, type SolveAnalysis, type Step, type StepAverage } from './analyse.js';

export type FindingKind =
  | 'pause-before-step'
  | 'pause-mid-step'
  | 'slow-step'
  | 'long-cross'
  | 'long-pair'
  | 'undone-moves'
  | 'rotations'
  | 'll-alg'
  | 'low-tps';

export type Severity = 'major' | 'moderate' | 'minor';

export interface Finding {
  /** Stable for the same solve, e.g. "pause-before-step:f2l-2@3120". */
  id: string;
  kind: FindingKind;
  severity: Severity;
  /** Short noun phrase for the headline, e.g. "a 1.4 s pause before the 2nd pair". */
  short: string;
  /** Plain-language explanation. */
  message: string;
  /** Estimated time lost, ms. */
  costMs: number;
  /** Time range to show in the replay, ms from the solve start. */
  fromMs: number;
  toMs: number;
  /** Indexes into the solve's moves (inclusive), when the finding is about specific moves. */
  moveFrom?: number;
  moveTo?: number;
}

export interface Diagnosis {
  headline: string;
  /** Ordered by cost, at most `MAX_FINDINGS`. */
  findings: Finding[];
  /** Sum of the shown findings' costs. */
  totalCostMs: number;
  /** True when nothing stood out. */
  clean: boolean;
}

export const MAX_FINDINGS = 5;
/** Findings costing less than this are noise. */
export const MIN_COST_MS = 250;

const PAIR_ALLOWANCE_MS = 300;
const LL_ALLOWANCE_MS = 400;
const CROSS_ALLOWANCE_MS = 500;
const ROTATION_COST_MS = 250;

const sec = (ms: number) => (ms / 1000).toFixed(ms < 10_000 ? 1 : 0);
const article = (n: number) => (n === 8 || n === 11 || n === 18 || (n >= 80 && n < 90) ? 'an' : 'a');
const lower = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const isCross = (step: string) => ['cross', 'xcross', 'xxcross', 'xxxcross'].includes(step);
const isPair = (step: string) => step.startsWith('f2l-');
const isLL = (step: string) => ['oll', 'pll', 'ocll', 'epll', 'cpll', 'eoll', 'll'].includes(step);

const severityOf = (costMs: number): Severity => (costMs >= 1000 ? 'major' : costMs >= 500 ? 'moderate' : 'minor');

function make(f: Omit<Finding, 'severity' | 'costMs'> & { costMs: number }): Finding {
  const costMs = Math.round(f.costMs);
  return { ...f, costMs, severity: severityOf(costMs) };
}

const where = (s: Step) => `the ${lower(stepLabel(s))}`;

/** Index range [first, last] of the moves that fall inside a step's time range. */
function moveRange(moves: readonly TimedMove[], from: number, to: number): [number, number] | undefined {
  let a = -1;
  let b = -1;
  moves.forEach((m, i) => {
    if (m.startMs >= from && m.endMs <= to + 1) {
      if (a < 0) a = i;
      b = i;
    }
  });
  return a < 0 ? undefined : [a, b];
}

export function diagnose(record: SolveRecord, analysis: SolveAnalysis, averages: readonly StepAverage[] = []): Diagnosis {
  const moves = record.moves;
  if (!moves.length || !analysis.splits.length) {
    return { headline: 'No moves to analyse', findings: [], totalCostMs: 0, clean: false };
  }
  const perMove = analysis.executionTps > 0 ? 1000 / analysis.executionTps : 150;
  const found: Finding[] = [];

  // (a) Pauses before a step (recognition) and inside a step.
  for (const s of analysis.splits) {
    const allowance = isCross(s.step) ? CROSS_ALLOWANCE_MS : isLL(s.step) ? LL_ALLOWANCE_MS : PAIR_ALLOWANCE_MS;
    const cost = s.recognitionMs - allowance;
    if (s.moveCount > 0 && cost >= MIN_COST_MS) {
      const first = moveRange(moves, s.startMs, s.endMs)?.[0];
      found.push(
        make({
          id: `pause-before-step:${s.step}@${Math.round(s.startMs)}`,
          kind: 'pause-before-step',
          short: `a ${sec(s.recognitionMs)} s pause before ${where(s)}`,
          message: isLL(s.step)
            ? `You stopped for ${sec(s.recognitionMs)} s before ${where(s)}, recognising the case. Drill it until you know it from every angle.`
            : isCross(s.step)
              ? `You waited ${sec(s.recognitionMs)} s before your first turn. Plan the cross during inspection so you can start moving at once.`
              : `You stopped for ${sec(s.recognitionMs)} s before ${where(s)}. Look for the next pair while you insert the current one.`,
          costMs: cost,
          fromMs: s.startMs,
          toMs: s.startMs + s.recognitionMs,
          moveFrom: first,
          moveTo: first,
        }),
      );
    }
  }
  const stepStarts = analysis.splits.map((s) => s.startMs);
  for (let i = 1; i < moves.length; i++) {
    const gap = moves[i]!.startMs - moves[i - 1]!.endMs;
    const prevEnd = moves[i - 1]!.endMs;
    if (gap < Math.max(500, 3 * perMove)) continue;
    if (stepStarts.some((t) => Math.abs(t - prevEnd) <= 1)) continue; // counted as a pause before a step
    const step = analysis.splits.find((s) => moves[i]!.startMs > s.startMs && moves[i]!.startMs <= s.endMs);
    const cost = gap - perMove;
    if (cost < MIN_COST_MS) continue;
    found.push(
      make({
        id: `pause-mid-step:${Math.round(prevEnd)}`,
        kind: 'pause-mid-step',
        short: `a ${sec(gap)} s pause in ${step ? where(step) : 'the middle of the solve'}`,
        message: `You stopped for ${sec(gap)} s in the middle of ${step ? where(step) : 'a step'}. A stall like this is usually a missed next move or a hunt for a piece.`,
        costMs: cost,
        fromMs: prevEnd,
        toMs: moves[i]!.startMs,
        moveFrom: i - 1,
        moveTo: i,
      }),
    );
  }

  // (b) Slow steps against the solver's own step averages.
  for (const s of analysis.splits) {
    const avg = averages.find((a) => a.step === s.step);
    if (!avg || avg.count < 3) continue;
    const time = s.endMs - s.startMs;
    const cost = time - avg.meanMs * 1.25;
    if (cost >= MIN_COST_MS * 2) {
      found.push(
        make({
          id: `slow-step:${s.step}@${Math.round(s.startMs)}`,
          kind: 'slow-step',
          short: `a slow ${lower(stepLabel(s))}`,
          message: `${stepLabel(s)} took ${sec(time)} s against your usual ${sec(avg.meanMs)} s.`,
          costMs: cost,
          fromMs: s.startMs,
          toMs: s.endMs,
          ...rangeProps(moves, s),
        }),
      );
    }
  }

  // (c) Cross and F2L inefficiency (move counts).
  for (const s of analysis.splits) {
    if (isCross(s.step)) {
      const extra = Math.max(0, ['cross', 'xcross', 'xxcross', 'xxxcross'].indexOf(s.step));
      const limit = 8 + 4 * extra;
      if (s.moveCount > limit) {
        found.push(
          make({
            id: `long-cross:${s.step}`,
            kind: 'long-cross',
            short: `${article(s.moveCount)} ${s.moveCount}-move ${lower(stepLabel(s))}`,
            message: `Your ${lower(stepLabel(s))} took ${s.moveCount} moves; a good one is ${limit} or fewer. Plan it fully in inspection.`,
            costMs: (s.moveCount - limit) * perMove,
            fromMs: s.startMs,
            toMs: s.endMs,
            ...rangeProps(moves, s),
          }),
        );
      }
    } else if (isPair(s.step)) {
      const slots = Math.max(1, s.pairNumbers?.length ?? 1);
      const limit = 8 * slots;
      if (s.moveCount > limit + 2) {
        found.push(
          make({
            id: `long-pair:${s.step}@${Math.round(s.startMs)}`,
            kind: 'long-pair',
            short: `${article(s.moveCount)} ${s.moveCount}-move ${lower(stepLabel(s))}`,
            message: `The ${lower(stepLabel(s))} took ${s.moveCount} moves; most pairs go in within ${limit}. Look for a shorter, more direct insertion.`,
            costMs: (s.moveCount - limit) * perMove,
            fromMs: s.startMs,
            toMs: s.endMs,
            ...rangeProps(moves, s),
          }),
        );
      }
    }
  }

  // (d) Mistakes: turns that were undone.
  found.push(...undoneMoves(moves, perMove));

  // Rotations mid-solve.
  const rotIdx = moves.map((m, i) => (isRotation(m.move) ? i : -1)).filter((i) => i >= 0);
  const f2lRots = rotIdx.filter((i) =>
    analysis.splits.some((s) => isPair(s.step) && moves[i]!.startMs >= s.startMs && moves[i]!.startMs <= s.endMs),
  );
  const rots = f2lRots.length >= 2 ? f2lRots : analysis.rotationCount >= 4 ? rotIdx : [];
  if (rots.length) {
    const a = rots[0]!;
    const b = rots.at(-1)!;
    found.push(
      make({
        id: `rotations:${f2lRots.length >= 2 ? 'f2l' : 'solve'}`,
        kind: 'rotations',
        short: `${rots.length} cube rotations`,
        message: `${rots.length} cube rotations${f2lRots.length >= 2 ? ' during F2L' : ''}. Each one costs a regrip and breaks look-ahead; try d or U moves, or solve the pair from where it is.`,
        costMs: rots.length * (ROTATION_COST_MS + 0),
        fromMs: moves[a]!.startMs,
        toMs: moves[b]!.endMs,
        moveFrom: a,
        moveTo: b,
      }),
    );
  }

  // (e) Last-layer algorithm choice: more moves than the standard algorithm.
  for (const s of analysis.splits) {
    if (s.step !== 'oll' && s.step !== 'pll') continue;
    const alg = referenceAlg(s);
    if (!alg || s.moveCount === 0) continue;
    const ref = parseAlg(alg).filter((m) => !isRotation(m)).length;
    const extra = s.moveCount - ref;
    if (extra >= 3) {
      found.push(
        make({
          id: `ll-alg:${s.step}`,
          kind: 'll-alg',
          short: `${extra} extra moves in ${s.step.toUpperCase()}`,
          message: `${s.step.toUpperCase()}${s.caseName ? ` ${s.caseName.replace(/^(OLL|PLL)\s*/, '')}` : ''} took ${s.moveCount} moves; the standard algorithm is ${ref}. The extra turns suggest a different algorithm, or a slip that was corrected.`,
          costMs: extra * perMove,
          fromMs: s.startMs,
          toMs: s.endMs,
          ...rangeProps(moves, s),
        }),
      );
    }
  }

  // (f) A step turned at a much lower pace than the rest of the solve.
  for (const s of analysis.splits) {
    if (s.moveCount < 6 || s.executionMs <= 0) continue;
    const pace = s.moveCount / (s.executionMs / 1000);
    if (pace < analysis.executionTps * 0.55) {
      const cost = s.executionMs - (s.moveCount / analysis.executionTps) * 1000;
      if (cost >= MIN_COST_MS * 2) {
        found.push(
          make({
            id: `low-tps:${s.step}@${Math.round(s.startMs)}`,
            kind: 'low-tps',
            short: `slow turning in ${where(s)}`,
            message: `You turned at ${pace.toFixed(1)} TPS in ${where(s)} against ${analysis.executionTps.toFixed(1)} in the rest of the solve. Fumbling or an awkward grip probably cost time here.`,
            costMs: cost,
            fromMs: s.startMs + s.recognitionMs,
            toMs: s.endMs,
            ...rangeProps(moves, s),
          }),
        );
      }
    }
  }

  const ranked = found
    .filter((f) => f.costMs >= MIN_COST_MS)
    .sort((a, b) => b.costMs - a.costMs || a.fromMs - b.fromMs || (a.id < b.id ? -1 : 1));
  const findings = dedupe(ranked).slice(0, MAX_FINDINGS);
  const totalCostMs = findings.reduce((n, f) => n + f.costMs, 0);
  return { headline: headlineOf(findings, totalCostMs), findings, totalCostMs, clean: findings.length === 0 };
}

function rangeProps(moves: readonly TimedMove[], s: Step): { moveFrom?: number; moveTo?: number } {
  const r = moveRange(moves, s.startMs, s.endMs);
  return r ? { moveFrom: r[0], moveTo: r[1] } : {};
}

/** Drop a finding that duplicates a bigger one over the same moves (e.g. a long step that is a pause). */
function dedupe(sorted: Finding[]): Finding[] {
  const broad = (f: Finding) => f.kind === 'slow-step' || f.kind === 'low-tps';
  const out: Finding[] = [];
  for (const f of sorted) {
    const dup = out.some((o) => o.kind === f.kind && o.fromMs === f.fromMs && o.toMs === f.toMs);
    // "A slow step" is explained by a more specific finding inside it (a pause, extra moves): keep the specific one.
    const explained =
      broad(f) && sorted.some((o) => o !== f && !broad(o) && o.fromMs >= f.fromMs - 1 && o.toMs <= f.toMs + 1);
    if (!dup && !explained) out.push(f);
  }
  return out;
}

function headlineOf(findings: readonly Finding[], totalMs: number): string {
  if (!findings.length) return 'Nothing stood out: a clean solve';
  const top = findings.slice(0, 2).map((f) => f.short);
  const rest = findings.length - 2;
  const list = rest > 0 ? `${top.join(', ')} and ${rest} more` : top.join(' and ');
  return `You lost about ${sec(totalMs)} s: ${list}`;
}

function referenceAlg(s: Step): string | undefined {
  const name = s.caseName?.trim();
  if (!name) return undefined;
  if (s.step === 'oll') {
    const n = Number(name.replace(/^OLL\s*/, ''));
    return Number.isInteger(n) ? OLL_ALGS[n - 1] : undefined;
  }
  const key = name.replace(/^PLL\s*/, '').replace(/-perm$/, '');
  return PLL_ALGS[key];
}

const isInverse = (a: TimedMove, b: TimedMove) =>
  a.move.family === b.move.family && a.move.amount !== 2 && a.move.amount === -b.move.amount;

/**
 * Turns that cancel: X followed by X' with only cancelling pairs between
 * (so "R U U' R'" is two nested pairs). Reported as one finding per outermost
 * cancelled stretch; the cost is the time spent making and unmaking them.
 */
function undoneMoves(moves: readonly TimedMove[], perMove: number): Finding[] {
  const stack: number[] = [];
  const spans: [number, number][] = [];
  moves.forEach((m, i) => {
    if (isRotation(m.move)) return;
    const top = stack.at(-1);
    if (top !== undefined && isInverse(moves[top]!, m)) {
      stack.pop();
      spans.push([top, i]);
    } else {
      stack.push(i);
    }
  });
  // Merge nested/adjacent spans into outermost stretches.
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const outer: [number, number][] = [];
  for (const sp of spans) {
    const last = outer.at(-1);
    if (last && sp[0] <= last[1] + 1 && sp[0] >= last[0]) last[1] = Math.max(last[1], sp[1]);
    else outer.push([...sp]);
  }
  return outer.map(([a, b]) => {
    const turns = moves.slice(a, b + 1).filter((m) => !isRotation(m.move)).length;
    const alg = moves
      .slice(a, b + 1)
      .map((m) => formatMove(m.move))
      .join(' ');
    return make({
      id: `undone-moves:${Math.round(moves[a]!.startMs)}`,
      kind: 'undone-moves',
      short: turns <= 2 ? 'a turn that was immediately undone' : `${turns} moves that cancelled out`,
      message:
        turns <= 2
          ? `You turned ${formatMove(moves[a]!.move)} and then straight back (${alg}): a mis-turn or a change of mind.`
          : `${turns} moves (${alg}) cancel each other out: you went down a path and backed out of it.`,
      costMs: Math.max(turns * perMove, moves[b]!.endMs - moves[a]!.startMs),
      fromMs: moves[a]!.startMs,
      toMs: moves[b]!.endMs,
      moveFrom: a,
      moveTo: b,
    });
  });
}
