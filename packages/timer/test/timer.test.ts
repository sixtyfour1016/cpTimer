import { describe, expect, it } from 'vitest';
import {
  INITIAL_TIMER_STATE,
  WCA_INSPECTION,
  calloutsBetween,
  elapsedMs,
  inspectionPenalty,
  isReady,
  step,
  type FinishedSolve,
  type TimerConfig,
  type TimerEvent,
  type TimerState,
} from '../src/index.js';

const NO_INSPECTION: TimerConfig = { inspection: null, holdMs: 300 };
const WITH_INSPECTION: TimerConfig = { inspection: WCA_INSPECTION, holdMs: 300 };

/** Replays "p@t" (press) / "r@t" (release) / "c@t" (cancel) and collects finished solves. */
function run(script: string, config: TimerConfig, state: TimerState = INITIAL_TIMER_STATE) {
  const finished: FinishedSolve[] = [];
  for (const token of script.split(/\s+/).filter(Boolean)) {
    const [kind, at] = token.split('@');
    const type = ({ p: 'press', r: 'release', c: 'cancel' } as const)[kind as 'p' | 'r' | 'c'];
    const t = step(state, { type, atMs: Number(at) } as TimerEvent, config);
    state = t.state;
    if (t.finished) finished.push(t.finished);
  }
  return { state, finished };
}

describe('timer without inspection', () => {
  it('times from release after a full hold to the next press', () => {
    const { state, finished } = run('p@0 r@400 p@12_740 r@12_800'.replaceAll('_', ''), NO_INSPECTION);
    expect(finished).toEqual([
      { result: { timeMs: 12_340, penalty: 'OK' }, startMs: 400, stopMs: 12_740, inspectionMs: null },
    ]);
    expect(state).toEqual(INITIAL_TIMER_STATE);
  });

  it('does not start when released before the hold time', () => {
    const { state, finished } = run('p@0 r@299', NO_INSPECTION);
    expect(finished).toEqual([]);
    expect(state.phase).toBe('idle');
  });

  it('ignores key auto-repeat while holding and running', () => {
    const { finished } = run('p@0 p@50 p@100 r@400 r@500 p@1400', NO_INSPECTION);
    expect(finished.map((f) => f.result.timeMs)).toEqual([1000]);
  });

  it('starts immediately with holdMs 0', () => {
    const { finished } = run('p@0 r@0 p@5000', { inspection: null, holdMs: 0 });
    expect(finished[0]?.result.timeMs).toBe(5000);
  });

  it('reports ready only after the hold time', () => {
    const holding = run('p@100', NO_INSPECTION).state;
    expect(isReady(holding, 399, NO_INSPECTION)).toBe(false);
    expect(isReady(holding, 400, NO_INSPECTION)).toBe(true);
  });

  it('ignores stops inside the misfire guard', () => {
    const { finished } = run('p@0 r@400 p@600 r@650 p@1400', { ...NO_INSPECTION, minSolveMs: 500 });
    expect(finished.map((f) => f.result.timeMs)).toEqual([1000]);
  });

  it('cancel discards a running solve', () => {
    const { state, finished } = run('p@0 r@400 c@900', NO_INSPECTION);
    expect(finished).toEqual([]);
    expect(state).toEqual(INITIAL_TIMER_STATE);
  });
});

describe('timer with inspection', () => {
  it('starts inspection on release and records the inspection time', () => {
    const { finished } = run('p@0 r@100 p@9000 r@9400 p@20400', WITH_INSPECTION);
    expect(finished).toEqual([
      { result: { timeMs: 11_000, penalty: 'OK' }, startMs: 9400, stopMs: 20_400, inspectionMs: 9300 },
    ]);
  });

  it('does not start the next inspection from the release after stopping', () => {
    const { state } = run('p@0 r@100 p@1000 r@1400 p@5000 r@5100', WITH_INSPECTION);
    expect(state).toEqual(INITIAL_TIMER_STATE);
    expect(run('p@6000 r@6100', WITH_INSPECTION, state).state).toEqual({
      phase: 'inspecting',
      inspectionStartMs: 6100,
    });
  });

  it('returns to inspection, not idle, after a short hold', () => {
    const { state } = run('p@0 r@100 p@2000 r@2100', WITH_INSPECTION);
    expect(state).toEqual({ phase: 'inspecting', inspectionStartMs: 100 });
  });

  it.each([
    [14_999, 'OK'],
    [15_000, '+2'],
    [15_001, '+2'],
    [16_999, '+2'],
    [17_000, 'DNF'],
    [17_001, 'DNF'],
  ] as const)('starting %i ms into inspection gives %s', (elapsed, penalty) => {
    const start = 100 + elapsed;
    const { finished } = run(`p@0 r@100 p@${start - 300} r@${start} p@${start + 8000}`, WITH_INSPECTION);
    expect(finished[0]?.result).toEqual({ timeMs: 8000, penalty });
  });

  it('exposes inspection elapsed time while holding', () => {
    const { state } = run('p@0 r@100 p@5000', WITH_INSPECTION);
    expect(elapsedMs(state, 5200)).toBe(5100);
  });
});

describe('inspection rules', () => {
  it('penalises per WCA A4', () => {
    expect(inspectionPenalty(0)).toBe('OK');
    expect(inspectionPenalty(16_000)).toBe('+2');
    expect(inspectionPenalty(30_000)).toBe('DNF');
  });

  it('announces each callout once across irregular ticks', () => {
    const ticks = [0, 3000, 7999, 8000, 11_000, 12_500, 16_000];
    const said = ticks.slice(1).flatMap((t, i) => calloutsBetween(ticks[i]!, t));
    expect(said).toEqual([8000, 12_000]);
  });
});
