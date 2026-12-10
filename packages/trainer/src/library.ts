/**
 * The case library: every F2L (41), OLL (57) and PLL (21) case, with a
 * reference algorithm, a familiar name and a recognition group. Cases are
 * identified by id ('f2l-<key>', 'oll-27', 'pll-T'); the user's own
 * algorithm for a case lives in their alg sheet, not here.
 */
import {
  applyMoves,
  invertAlg,
  OLL_ALGS,
  parseAlg,
  PLL_ALGS,
  reframe,
  solvedState,
  type CubieState,
} from '@cube/engine';
import { f2lGroup, f2lKey, F2L_ALGS } from './f2l.js';

export type CaseSet = 'f2l' | 'oll' | 'pll';

export const CASE_SETS: readonly { id: CaseSet; name: string }[] = [
  { id: 'f2l', name: 'F2L' },
  { id: 'oll', name: 'OLL' },
  { id: 'pll', name: 'PLL' },
];

export interface CaseDef {
  id: string;
  set: CaseSet;
  /** Short name: 'OLL 27', 'T-perm', 'Corner in slot 3'. */
  name: string;
  /** Nickname where cubers have one ('Sune'). */
  nickname?: string;
  group: string;
  /** A good, common algorithm, used until the user picks their own. */
  alg: string;
}

const OLL_GROUPS: readonly [string, number[]][] = [
  ['Cross', [21, 22, 23, 24, 25, 26, 27]],
  ['Dot', [1, 2, 3, 4, 17, 18, 19, 20]],
  ['Line', [51, 52, 55, 56]],
  ['Small L', [47, 48, 49, 50, 53, 54]],
  ['T shape', [33, 45]],
  ['P shape', [31, 32, 43, 44]],
  ['C shape', [34, 46]],
  ['W shape', [36, 38]],
  ['Square', [5, 6]],
  ['Small lightning', [7, 8, 11, 12]],
  ['Big lightning', [39, 40]],
  ['Fish', [9, 10, 35, 37]],
  ['Knight move', [13, 14, 15, 16]],
  ['Awkward', [29, 30, 41, 42]],
  ['Corners oriented', [28, 57]],
];

const OLL_NICKNAMES: Record<number, string> = {
  21: 'H',
  22: 'Pi',
  23: 'Headlights',
  24: 'Chameleon',
  25: 'Bowtie',
  26: 'Anti-Sune',
  27: 'Sune',
  33: 'Key',
  45: 'T',
  44: 'P',
  57: 'H (corners oriented)',
};

const PLL_GROUPS: readonly [string, string[]][] = [
  ['Edges only', ['Ua', 'Ub', 'H', 'Z']],
  ['Corners only', ['Aa', 'Ab', 'E']],
  ['Adjacent swap', ['T', 'F', 'Ja', 'Jb', 'Ra', 'Rb', 'Ga', 'Gb', 'Gc', 'Gd']],
  ['Diagonal swap', ['Y', 'V', 'Na', 'Nb']],
];

const F2L_GROUP_ORDER = ['Corner up', 'Corner on side', 'Edge in slot', 'Corner in slot', 'Both in slot'];

/** The case an algorithm solves: inverse from solved, cross on D, front on F. */
export function stateOfAlg(alg: string): CubieState {
  return reframe(applyMoves(solvedState(), invertAlg(parseAlg(alg))), { D: 'D', F: 'F' })!;
}

function buildF2l(): CaseDef[] {
  const keyed = F2L_ALGS.map((alg) => ({ alg, key: f2lKey(stateOfAlg(alg)) }));
  const groups = new Map<string, { alg: string; key: string }[]>();
  for (const k of keyed) groups.set(f2lGroup(k.key), [...(groups.get(f2lGroup(k.key)) ?? []), k]);
  return F2L_GROUP_ORDER.flatMap((group) =>
    (groups.get(group) ?? [])
      .sort((a, b) => (a.key < b.key ? -1 : 1))
      .map(({ alg, key }, i) => ({ id: `f2l-${key}`, set: 'f2l' as const, name: `${group} ${i + 1}`, group, alg })),
  );
}

export const CASES: readonly CaseDef[] = [
  ...buildF2l(),
  ...OLL_GROUPS.flatMap(([group, numbers]) =>
    numbers.map((n) => ({
      id: `oll-${n}`,
      set: 'oll' as const,
      name: `OLL ${n}`,
      ...(OLL_NICKNAMES[n] && { nickname: OLL_NICKNAMES[n] }),
      group,
      alg: OLL_ALGS[n - 1]!,
    })),
  ),
  ...PLL_GROUPS.flatMap(([group, names]) =>
    names.map((n) => ({ id: `pll-${n}`, set: 'pll' as const, name: `${n}-perm`, group, alg: PLL_ALGS[n]! })),
  ),
];

const BY_ID = new Map(CASES.map((c) => [c.id, c]));
export const caseById = (id: string): CaseDef | undefined => BY_ID.get(id);
export const casesOf = (set: CaseSet): CaseDef[] => CASES.filter((c) => c.set === set);
