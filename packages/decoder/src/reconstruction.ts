/**
 * A decoded solve as a CFOP reconstruction in JSON:
 *
 *   {
 *     "scramble": "...", "solution": "...", "solved": true, "moveCount": 52,
 *     "steps": [
 *       { "step": "XCross", "moves": "...", "pairs": ["FR"] },   // pairs solved together with the cross
 *       { "step": "F2L 2", "slot": "BL", "moves": "..." },
 *       { "step": "OLL", "case": "OLL 27", "moves": "..." },
 *       { "step": "PLL", "case": "Ua-perm", "moves": "..." },
 *       { "step": "AUF", "moves": "U'" }
 *     ]
 *   }
 *
 * Steps come from the engine's CFOP segmentation (state after every move). Pairs finished on
 * the same move as the cross make it an XCross (XXCross, ...); later pairs are listed one each.
 */
import { SOLVED_FACELETS, type Move, type StepSplit } from '@cube/contracts';
import { applyMoves, formatAlg, isSolved, parseAlg, ROTATIONS, segment, simplify } from '@cube/engine';

export interface ReconstructionStep {
  step: string;
  moves: string;
  slot?: string;
  pairs?: string[];
  case?: string;
  /** See `withConfidence`: how sure the decoder is of this step's end state (and of `case`). */
  confidence?: number;
  caseConfidence?: number;
}

export interface Reconstruction {
  scramble: string;
  solution: string;
  solved: boolean;
  moveCount: number;
  steps: ReconstructionStep[];
}

const CROSS_NAMES = ['Cross', 'XCross', 'XXCross', 'XXXCross', 'XXXXCross'];

/**
 * `moves` must be the turns that actually produce the states (e.g. the decoder's fixed-frame
 * turns); `shown`, if given, is how to write each of them (e.g. relative to the camera; null hides it).
 */
export function reconstruct(scramble: string, moves: readonly Move[], shown: readonly (Move | null)[] = moves): Reconstruction {
  return reconstructDetailed(scramble, moves, shown).rec;
}

/** reconstruct(), plus for each step the index of its last move (-1 for an empty step). */
function reconstructDetailed(scramble: string, moves: readonly Move[], shown: readonly (Move | null)[] = moves): { rec: Reconstruction; ends: number[] } {
  const ends: number[] = [];
  const start = applyMoves(SOLVED_FACELETS, parseAlg(scramble));
  const end = applyMoves(start, moves);
  // Move i gets time i, so a split's endMs is the index of its last move.
  const record = {
    id: 'decoded',
    source: 'video' as const,
    scramble,
    startState: start,
    moves: moves.map((move, i) => ({ move, startMs: i, endMs: i, confidence: 1 })),
    events: {},
    endState: end,
    solved: isSolved(end),
  };
  const splits: StepSplit[] = moves.length ? segment(record, 'CFOP') : [];
  const steps: ReconstructionStep[] = [];
  let from = 0;
  let crossEnd = -1;
  const pairsWithCross: string[] = [];
  let f2lIndex = 0;
  const take = (to: number) => {
    // Shown moves are simplified per step (a decoder's cancelling pairs such as R R' vanish).
    const part = formatAlg(simplify(shown.slice(from, to + 1).filter((m): m is Move => m !== null)));
    from = to + 1;
    return part;
  };
  for (const s of splits) {
    if (s.step === 'cross') {
      crossEnd = s.endMs;
      steps.push({ step: 'Cross', moves: take(s.endMs) }); ends.push(s.endMs);
    } else if (s.step.startsWith('f2l-')) {
      if (s.endMs === crossEnd || (s.endMs < from && crossEnd >= 0)) {
        pairsWithCross.push(s.caseName ?? '?');
        const cross = steps[0]!;
        cross.pairs = pairsWithCross;
        cross.step = CROSS_NAMES[Math.min(pairsWithCross.length, 4)]!;
        ends[0] = Math.max(ends[0]!, s.endMs);
        continue;
      }
      f2lIndex++;
      const step: ReconstructionStep = { step: `F2L ${pairsWithCross.length + f2lIndex}`, moves: take(s.endMs) };
      if (s.caseName) step.slot = s.caseName;
      steps.push(step); ends.push(s.endMs);
    } else {
      const name = s.step === 'auf' ? 'AUF' : s.step.toUpperCase();
      const step: ReconstructionStep = { step: name, moves: s.endMs >= from ? take(s.endMs) : '' };
      if (s.caseName && s.step !== 'auf') step.case = s.step === 'pll' ? s.caseName.replace(/-perm$/i, ' Perm') : s.caseName;
      steps.push(step); ends.push(s.endMs);
    }
  }
  if (from < moves.length) {
    const rest = take(moves.length - 1);
    if (rest) { steps.push({ step: 'Unassigned', moves: rest }); ends.push(moves.length - 1); }
  }
  return { rec: { scramble, solution: formatAlg(shown.filter((m): m is Move => m !== null)), solved: isSolved(end), moveCount: moves.length, steps }, ends };
}

/** A decoded path: its turns (fixed frame, as the decoder returns them) and score. */
export interface ScoredPath { moves: readonly Move[]; score: number }

/**
 * Per-fact confidence from the decoder's alternatives (decodeObservations with `alternatives`): for each
 * step, the score margin between the chosen path and the best alternative that does not pass through the
 * same cube state at the end of that step (for OLL/PLL `case`: that names a different case), turned into
 * 1 / (1 + exp(-margin / temperature)). A fact no listed alternative disagrees with gets the margin to the
 * worst listed alternative (a lower bound). The temperature defaults to a third of the move cost: an
 * alternative that needs one more move's worth of evidence leaves the fact at ~0.95. Not yet calibrated on
 * real solves.
 */
export function withConfidence(rec: Reconstruction, best: ScoredPath, alternatives: readonly ScoredPath[], moveCost: number, temperature = moveCost / 3): Reconstruction {
  if (!alternatives.length) return rec;
  const start = applyMoves(SOLVED_FACELETS, parseAlg(rec.scramble));
  // States up to orientation, so paths with whole-cube rotations compare with fixed-frame ones.
  const canon = (f: string) => ROTATIONS.reduce((b, r) => { const g = applyMoves(f, r.moves); return g < b ? g : b; }, f);
  const statesOf = (ms: readonly Move[]) => {
    const out = [start];
    for (const m of ms) out.push(applyMoves(out[out.length - 1]!, [m]));
    return out.map(canon);
  };
  const { ends } = reconstructDetailed(rec.scramble, best.moves);
  const bestStates = statesOf(best.moves);
  const alts = alternatives.map((a) => ({ score: a.score, states: new Set(statesOf(a.moves)), steps: reconstruct(rec.scramble, a.moves).steps }));
  const worst = Math.min(...alts.map((a) => a.score));
  const conf = (disagree: (a: (typeof alts)[number]) => boolean) => {
    const others = alts.filter(disagree);
    const margin = best.score - (others.length ? Math.max(...others.map((a) => a.score)) : worst);
    return Math.round(1000 / (1 + Math.exp(-margin / temperature))) / 1000;
  };
  const steps = rec.steps.map((st, i) => {
    const out = { ...st };
    const state = bestStates[ends[i]! + 1];
    if (state !== undefined) out.confidence = conf((a) => !a.states.has(state));
    if (st.case !== undefined) out.caseConfidence = conf((a) => a.steps.find((x) => x.step === st.step)?.case !== st.case);
    return out;
  });
  return { ...rec, steps };
}
