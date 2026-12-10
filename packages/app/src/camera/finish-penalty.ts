import { FACES, SOLVED_FACELETS, WCA_SCHEME, type FrameObservation } from '@cube/contracts';
import { CAM } from '@cube/decoder';
import { applyMove } from '@cube/engine';
import type { Penalty } from '@cube/timer';

/** Practice grace, not a competition rule. Capture a little beyond the deadline to confirm a stable state. */
export const FINISH_GRACE_MS = 1500;
const SIDES = ['up', 'right', 'front', 'down', 'left', 'back'];
const SINGLE_TURNS = FACES.flatMap((family) => ([1, 2, -1] as const).map((amount) => ({family, amount})));
const ONE_AWAY = SINGLE_TURNS.map((move) => applyMove(SOLVED_FACELETS, move));
const FRAME_GAP_MS = 180;
const isSolved = (s: string) => s.length === 54 && FACES.every((_, i) => s.slice(i * 9, i * 9 + 9) === s[i * 9 + 4]!.repeat(9));

/** Use stationary, distinct observations, not decoded move timestamps alone. Null means no verdict. */
export function classifyFinish(observations: readonly FrameObservation[], stopMs: number, finishStates: readonly string[]): Penalty | null {
  const deadline = stopMs + FINISH_GRACE_MS;
  const extra = [...new Set(finishStates)].filter((s) => !isSolved(s) && !ONE_AWAY.includes(s));
  const last = finishStates.at(-1);
  const endsSolved = last !== undefined && isSolved(last);
  let run: { kind: Penalty; first: number; last: number; count: number } | undefined;
  let multiSeen = false;
  let verdict: Penalty | null = null;
  for (const o of [...observations].sort((a, b) => a.tMs - b.tMs)) {
    if (o.tMs < stopMs + 150 || o.tMs > deadline + FRAME_GAP_MS) continue;
    if (run && o.tMs <= run.last) continue;
    const kind = frameVerdict(o, extra);
    if (!kind) { run = undefined; continue; }
    if (!run || run.kind !== kind || o.tMs - run.last > FRAME_GAP_MS) {
      run = {kind, first: o.tMs, last: o.tMs, count: 1};
    } else { run.last = o.tMs; run.count++; }
    if (run.count < 3 || run.last - run.first < 60) continue;
    if (kind === 'OK' && run.first <= deadline && endsSolved) return multiSeen ? 'DNF' : 'OK';
    if (kind === 'DNF' && run.last <= deadline) multiSeen = true;
    if (kind !== 'OK' && run.first <= deadline && run.last >= deadline) verdict = kind;
  }
  return verdict;
}

function frameVerdict(o: FrameObservation, extra: readonly string[]): Penalty | null {
  if (!o.cubeFound || o.midTurn || o.motion?.some((m) => m.confidence > 0.5)) return null;
  const items: [number, string][] = [];
  const centers = new Set<number>();
  for (const side of o.sides) {
    const index = SIDES.indexOf(side.side);
    if (index < 0) continue;
    side.stickers.forEach(({color, confidence}, i) => {
      if (!color || confidence < 0.65) return;
      const f = FACES.find((face) => WCA_SCHEME[face] === color);
      if (!f) return;
      items.push([index * 9 + i, f]);
      if (i === 4) centers.add(index);
    });
  }
  if (centers.size < 2 || items.length < 12) return null;
  const errors = (state: string) => {
    let best = Infinity;
    for (const perm of CAM) {
      if (items.some(([i, f]) => i % 9 === 4 && state[perm[i]!] !== f)) continue;
      let count = 0;
      for (const [i, f] of items) if (state[perm[i]!] !== f) count++;
      best = Math.min(best, count);
    }
    return best;
  };
  const solved = errors(SOLVED_FACELETS);
  // Hidden faces can make an unsolved cube look solved. Require the reconstruction to also end solved
  // before letting an apparently solved frame clear an existing video penalty (enforced by the caller).
  if (solved === 0 && extra.every((s) => errors(s) > 0)) return 'OK';
  const one = Math.min(...ONE_AWAY.map(errors));
  const more = Math.min(...extra.map(errors));
  if (one === 0 && solved >= 2 && more >= 2) return '+2';
  if (more === 0 && solved >= 2 && one >= 2) return 'DNF';
  return null;
}

type AppliedPenalty = Exclude<Penalty, 'OK'>;
export interface FinishPenaltyFields {
  penalty: Penalty;
  penaltyManual?: boolean;
  videoPenalty?: { base: Penalty; applied: AppliedPenalty };
}

/** Only revise penalties we can attribute to this rule; unknown evidence never changes a result. */
export function finishPenaltyPatch(row: FinishPenaltyFields, verdict: Penalty | null): Partial<FinishPenaltyFields> {
  if (!verdict || row.penaltyManual || (row.videoPenalty && row.videoPenalty.applied !== row.penalty)) return {};
  const previous = row.videoPenalty;
  if (!previous && row.penalty !== 'OK' && row.penaltyManual === undefined) return {};
  const base = previous?.base ?? row.penalty;
  if (verdict === 'OK' && previous) return { penalty: base, videoPenalty: undefined };
  if (verdict === 'DNF' && base !== 'DNF') return { penalty: 'DNF', videoPenalty: { base, applied: 'DNF' } };
  if (verdict === '+2' && base === 'OK') return { penalty: '+2', videoPenalty: { base, applied: '+2' } };
  if (verdict === '+2' && previous && base === '+2') return { penalty: '+2', videoPenalty: undefined };
  return {};
}
