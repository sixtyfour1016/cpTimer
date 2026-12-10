/**
 * Coach layer 1: measured facts about one solve, and plain-language
 * insights drawn from them by fixed rules. Everything here is computed from
 * the moves and their times; nothing is guessed.
 *
 * Layer 2 (what was possible: optimal cross, free pairs) and layer 3 (an
 * LLM that explains and spots patterns) build on this output.
 */
import { WCA_SCHEME, type Face, type Method, type SolveRecord, type StepSplit } from '@cube/contracts';
import { isRotation, segment } from '@cube/engine';

/** A gap between two turns long enough to count as a pause. */
export const PAUSE_MS = 400;

export interface Pause {
  /** When the pause started (end of the previous turn), ms from the timer start. */
  atMs: number;
  durationMs: number;
  /** The step the next turn belongs to: a pause is charged to what it delays. */
  step: string;
}

export interface Insight {
  tone: 'good' | 'tip';
  title: string;
  detail: string;
}

export interface SolveAnalysis {
  method: Method;
  splits: Step[];
  totalMs: number;
  /** Turns, not counting whole-cube rotations. */
  moveCount: number;
  rotationCount: number;
  /** Turns per second over the whole solve. */
  tps: number;
  /** Turns per second while turning: the solve minus pauses. */
  executionTps: number;
  recognitionMs: number;
  pauses: Pause[];
  insights: Insight[];
}

const COLOUR_NAMES: Record<string, string> = { W: 'white', Y: 'yellow', G: 'green', B: 'blue', R: 'red', O: 'orange' };

/**
 * A CFOP step as shown to the user. Zero-move pairs are merged away: a pair
 * that came free with the cross makes it an xcross, a pair that came free
 * with another pair makes that a multislot. `caseName` is the engine's:
 * cross 'D' (the face), pairs 'FR', OLL 'OLL 41', PLL 'Ja-perm', AUF 'U2'
 * (empty for none); see `stepCase` for the short display tag.
 */
export interface Step extends StepSplit {
  /** The F2L slots this step solved, e.g. ['FR'] for a pair, ['BR'] for an xcross's pair. */
  slots?: string[];
  /** For pair steps: the pair numbers (1-4) it covers; more than one for a multislot. */
  pairNumbers?: number[];
}

const ORDINALS = ['', '1st', '2nd', '3rd', '4th'];
const EXTENDED: Record<string, string> = { xcross: 'XCross', xxcross: 'XXCross', xxxcross: 'XXXCross' };
const EXTENDED_IDS = ['cross', 'xcross', 'xxcross', 'xxxcross'];
const isCrossStep = (step: string) => EXTENDED_IDS.includes(step);

/** Human names for step ids: f2l-2 is "2nd pair". */
export function stepLabel(split: Pick<Step, 'step'> & Partial<Pick<Step, 'caseName' | 'pairNumbers'>>): string {
  const pair = /^f2l-(\d)$/.exec(split.step);
  if (pair) {
    const nums = split.pairNumbers?.length ? split.pairNumbers : [Number(pair[1])];
    const ords = nums.map((n) => ORDINALS[n] ?? `${n}th`);
    return `${ords.join(' + ')} pair`;
  }
  const names: Record<string, string> = {
    cross: 'Cross',
    ...EXTENDED,
    oll: 'OLL',
    pll: 'PLL',
    eoll: 'EOLL',
    ocll: 'OCLL',
    cpll: 'CPLL',
    epll: 'EPLL',
    auf: 'AUF',
    fb: 'First block',
    sb: 'Second block',
    cmll: 'CMLL',
    lse: 'LSE',
    eoline: 'EOLine',
    f2l: 'F2L',
    ll: 'Last layer',
  };
  return names[split.step] ?? split.step;
}

/** Short tag shown next to the label; never repeats the label's words. */
export function stepCase(split: Step): string | undefined {
  const { step, caseName } = split;
  if (isCrossStep(step)) return crossColour(caseName);
  if (step.startsWith('f2l-')) return split.slots?.length ? split.slots.join(' + ') : caseName || undefined;
  if (step === 'oll') return caseName?.replace(/^OLL\s*/, '') || undefined;
  if (step === 'pll') return caseName?.replace(/^PLL\s*/, '').replace(/-perm$/, '') || undefined;
  return caseName || undefined;
}

/** Merge zero-move pairs into the step before them (see `Step`). */
export function mergeFree(splits: readonly StepSplit[]): Step[] {
  const out: Step[] = [];
  for (const s of splits) {
    const pair = /^f2l-(\d)$/.exec(s.step);
    const prev = out.at(-1);
    if (pair && s.moveCount === 0 && prev) {
      const slot = s.caseName ? [s.caseName] : [];
      const k = EXTENDED_IDS.indexOf(prev.step);
      if (k >= 0 && k < 3) {
        prev.step = EXTENDED_IDS[k + 1]!;
        prev.slots = [...(prev.slots ?? []), ...slot];
        continue;
      }
      if (prev.step.startsWith('f2l-')) {
        prev.slots = [...(prev.slots ?? []), ...slot];
        prev.pairNumbers = [...(prev.pairNumbers ?? []), Number(pair[1])];
        continue;
      }
    }
    const step: Step = { ...s };
    if (pair) {
      step.slots = s.caseName ? [s.caseName] : [];
      step.pairNumbers = [Number(pair[1])];
    }
    out.push(step);
  }
  return out;
}

/** The cross colour from the engine's case name (the face whose centre colour it is). */
export const crossColour = (caseName: string | undefined): string | undefined =>
  caseName && caseName in WCA_SCHEME ? COLOUR_NAMES[WCA_SCHEME[caseName as Face]] : undefined;

export function analyse(record: SolveRecord, method: Method = 'CFOP'): SolveAnalysis {
  const splits = mergeFree(record.moves.length ? segment(record, method) : []);
  const turns = record.moves.filter((m) => !isRotation(m.move));
  const first = record.moves[0]?.startMs ?? 0;
  const last = record.moves.at(-1)?.endMs ?? first;
  const totalMs =
    record.events.timerStopMs !== undefined && record.events.timerStartMs !== undefined
      ? record.events.timerStopMs - record.events.timerStartMs
      : last - first;
  const recognitionMs = splits.reduce((sum, s) => sum + s.recognitionMs, 0);
  const executionMs = Math.max(1, totalMs - recognitionMs);
  const pauses = findPauses(record, splits);

  const base = {
    method,
    splits,
    totalMs,
    moveCount: turns.length,
    rotationCount: record.moves.length - turns.length,
    tps: totalMs > 0 ? turns.length / (totalMs / 1000) : 0,
    executionTps: turns.length / (executionMs / 1000),
    recognitionMs,
    pauses,
  };
  return { ...base, insights: method === 'CFOP' ? cfopInsights(base) : [] };
}

function findPauses(record: SolveRecord, splits: readonly Step[]): Pause[] {
  const pauses: Pause[] = [];
  for (let i = 1; i < record.moves.length; i++) {
    const gap = record.moves[i]!.startMs - record.moves[i - 1]!.endMs;
    if (gap < PAUSE_MS) continue;
    const at = record.moves[i]!.startMs;
    const step = splits.find((s) => at > s.startMs && at <= s.endMs)?.step ?? splits.at(-1)?.step ?? 'solve';
    pauses.push({ atMs: record.moves[i - 1]!.endMs, durationMs: gap, step });
  }
  return pauses;
}

const s1 = (ms: number) => (ms / 1000).toFixed(ms < 10_000 ? 2 : 1);

/** Rules of thumb for CFOP, each tied to a measured number. */
function cfopInsights(a: Omit<SolveAnalysis, 'insights'>): Insight[] {
  const out: Insight[] = [];
  const by = (step: string) => a.splits.find((s) => s.step === step);
  const extra = (s: Step) => Math.max(0, EXTENDED_IDS.indexOf(s.step));
  const pairs = a.splits.filter((s) => s.step.startsWith('f2l-'));

  const cross = a.splits.find((s) => isCrossStep(s.step));
  if (cross) {
    const colour = crossColour(cross.caseName);
    if (cross.moveCount > 8 + 4 * extra(cross)) {
      out.push({
        tone: 'tip',
        title: `${stepLabel(cross)} took ${cross.moveCount} moves`,
        detail:
          extra(cross) > 0
              ? `Plan the whole ${colour ? `${colour} ` : ''}${stepLabel(cross).toLowerCase()} during inspection, before you start.`
              : `Almost every cross can be solved in 8 moves or fewer. Plan the whole ${colour ? `${colour} ` : ''}cross during inspection, before you start.`,
      });
    } else if (cross.recognitionMs < 150 && cross.executionMs < 2000) {
      out.push({
        tone: 'good',
        title: `Clean ${colour ? `${colour} ` : ''}${stepLabel(cross).toLowerCase()}`,
        detail: `${cross.moveCount} moves in ${s1(cross.endMs - cross.startMs)} s, executed straight from inspection.`,
      });
    }
  }

  if (pairs.length) {
    const recog = pairs.reduce((n, s) => n + s.recognitionMs, 0);
    const total = pairs.reduce((n, s) => n + (s.endMs - s.startMs), 0);
    const share = total > 0 ? recog / total : 0;
    const slowest = pairs.reduce((a, b) => (b.recognitionMs > a.recognitionMs ? b : a));
    if (share > 0.3) {
      out.push({
        tone: 'tip',
        title: `${Math.round(share * 100)}% of F2L was spent looking`,
        detail: `${s1(recog)} s of your ${s1(total)} s F2L went on finding the next pair. The longest search was before ${stepLabel(slowest).toLowerCase()} (${s1(slowest.recognitionMs)} s). Slow down your turning slightly so your eyes can track the next pair while you insert this one.`,
      });
    } else if (share < 0.15 && total > 0) {
      out.push({
        tone: 'good',
        title: 'Smooth F2L',
        detail: `Only ${Math.round(share * 100)}% of F2L was spent pausing: you were finding pairs while turning.`,
      });
    }
  }

  for (const step of ['oll', 'pll', 'ocll', 'epll'] as const) {
    const s = by(step);
    if (!s) continue;
    if (s.moveCount === 0) {
      out.push({ tone: 'good', title: `${stepLabel(s)} skip`, detail: 'Nothing to do: enjoy it.' });
    } else if (s.recognitionMs > 1000) {
      out.push({
        tone: 'tip',
        title: `${s1(s.recognitionMs)} s pause before ${stepLabel(s)}${stepCase(s) ? ` ${stepCase(s)}` : ''}`,
        detail: `The pause before a last-layer case should be under half a second. Drill this case until you know it from two sides.`,
      });
    }
  }

  const pauseTotal = a.pauses.reduce((n, p) => n + p.durationMs, 0);
  if (a.totalMs > 0 && pauseTotal / a.totalMs > 0.2) {
    const longest = a.pauses.reduce((x, y) => (y.durationMs > x.durationMs ? y : x));
    out.push({
      tone: 'tip',
      title: `Pauses cost ${s1(pauseTotal)} s`,
      detail: `You turn at ${a.executionTps.toFixed(1)} TPS when moving but average ${a.tps.toFixed(1)}. The longest pause was ${s1(longest.durationMs)} s, in ${stepLabel({ step: longest.step }).toLowerCase()}.`,
    });
  }

  if (a.rotationCount >= 4) {
    out.push({
      tone: 'tip',
      title: `${a.rotationCount} cube rotations`,
      detail: 'Each rotation costs time and breaks look-ahead. Try solving back pairs with d or U moves instead of y.',
    });
  }

  return out;
}

export interface StepAverage {
  step: string;
  label: string;
  /** Mean step time across the solves that have it. */
  meanMs: number;
  meanRecognitionMs: number;
  count: number;
}

/** Mean time per step across many analysed solves, in the order steps occur. */
export function stepAverages(analyses: readonly SolveAnalysis[]): StepAverage[] {
  const acc = new Map<string, { total: number; recog: number; count: number; order: number }>();
  for (const a of analyses) {
    a.splits.forEach((s, i) => {
      const e = acc.get(s.step) ?? { total: 0, recog: 0, count: 0, order: i };
      e.total += s.endMs - s.startMs;
      e.recog += s.recognitionMs;
      e.count++;
      e.order = Math.min(e.order, i);
      acc.set(s.step, e);
    });
  }
  return [...acc.entries()]
    .sort((x, y) => x[1].order - y[1].order)
    .map(([step, e]) => ({
      step,
      label: stepLabel({ step }),
      meanMs: e.total / e.count,
      meanRecognitionMs: e.recog / e.count,
      count: e.count,
    }));
}
