import { describe, expect, it } from 'vitest';
import { formatAlg, invertAlg, parseAlg } from '@cube/engine';
import {
  WCA_INSPECTION,
  consume,
  initialCubeInput,
  stepCubeInput,
  type CubeFinished,
  type CubeInputEvent,
  type CubeInputState,
} from '../src/index.js';

const SCRAMBLE = "R U R' F2 D L'";

function play(events: CubeInputEvent[], inspection = false, state: CubeInputState = initialCubeInput()) {
  const finished: CubeFinished[] = [];
  for (const e of events) {
    const t = stepCubeInput(state, e, { inspection: inspection ? WCA_INSPECTION : null });
    state = t.state;
    if (t.finished) finished.push(t.finished);
  }
  return { state, finished };
}

const moves = (alg: string, fromMs: number, stepMs = 100): CubeInputEvent[] =>
  parseAlg(alg).map((move, i) => ({ type: 'move', move, atMs: fromMs + i * stepMs }));

describe('cube input timing', () => {
  it('times from the first turn to solved, recording every move', () => {
    const solution = formatAlg(invertAlg(parseAlg(SCRAMBLE)));
    const { state, finished } = play([
      { type: 'scramble', scramble: SCRAMBLE, applied: true, atMs: 0 },
      ...moves(solution, 5000, 250),
    ]);
    expect(state.phase).toBe('done');
    expect(finished).toHaveLength(1);
    expect(finished[0]!.result).toEqual({ timeMs: 1250, penalty: 'OK' });
    expect(finished[0]!.moves.map((m) => m.startMs)).toEqual([0, 250, 500, 750, 1000, 1250]);
  });

  it('waits for the solver before inspecting a self-scrambled cube, ignoring turns', () => {
    const waiting = play(
      [{ type: 'scramble', scramble: SCRAMBLE, applied: true, atMs: 0 }, ...moves('R U', 500)],
      true,
    );
    expect(waiting.state.phase).toBe('scrambled');
    expect(waiting.state.inspectionStartMs).toBeNull();
    const started = play([{ type: 'startInspection', atMs: 60_000 }], true, waiting.state).state;
    expect(started.phase).toBe('ready');
    expect(started.inspectionStartMs).toBe(60_000);
  });

  it('applies the inspection penalty from the first turn', () => {
    const solution = formatAlg(invertAlg(parseAlg(SCRAMBLE)));
    const { finished } = play(
      [
        { type: 'scramble', scramble: SCRAMBLE, applied: true, atMs: 0 },
        { type: 'startInspection', atMs: 0 },
        ...moves(solution, 16_000),
      ],
      true,
    );
    expect(finished[0]!.result.penalty).toBe('+2');
    expect(finished[0]!.inspectionMs).toBe(16_000);
  });

  it('does not start on a whole-cube rotation', () => {
    const { state } = play([{ type: 'scramble', scramble: SCRAMBLE, applied: true, atMs: 0 }, ...moves('y x2', 100)]);
    expect(state.phase).toBe('ready');
  });

  it('guides a physical cube through the scramble, including a wrong turn', () => {
    let s = play([{ type: 'scramble', scramble: SCRAMBLE, applied: false, atMs: 0 }]).state;
    expect(s.phase).toBe('scrambling');
    expect(formatAlg(s.remaining)).toBe(SCRAMBLE);
    s = play(moves('R U B', 0), false, s).state; // B is wrong
    expect(formatAlg(s.remaining)).toBe("B' R' F2 D L'");
    s = play(moves("B' R' F", 0), false, s).state; // undo B, then the first quarter of F2
    expect(formatAlg(s.remaining)).toBe("F D L'");
    s = play(moves("F D L'", 0), false, s).state;
    expect(s.phase).toBe('ready');
  });
});

describe('consume', () => {
  const m = (alg: string) => parseAlg(alg);
  it.each([
    ['R U', 'R', 'U'],
    ['R2 U', 'R', 'R U'],
    ['R2 U', "R'", "R' U"],
    ['R U', 'R2', "R' U"],
    ['R U', "R'", 'R2 U'],
    ['R U', 'L', "L' R U"],
  ])('%s after %s leaves %s', (remaining, move, left) => {
    expect(formatAlg(consume(m(remaining), m(move)[0]!))).toBe(left);
  });
});
