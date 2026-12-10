/** Pure helpers behind the Cubes settings tab. */
import type { CubeLube, CubeModel, CubeRow, CubeSetup, LubeRow, SetupChange } from '../gear/types.js';
import { describeSetup, findModel, normaliseSetup, versionOf } from '../gear/catalogue.js';
import { describeLubeList, lubeEntry, lubeName, withLubes } from '../gear/lubes.js';

export const CHANGE_KINDS: ReadonlyArray<readonly [SetupChange, string]> = [
  ['settings', 'Tuned settings'],
  ['lube', 'Lubed'],
  ['clean', 'Cleaned'],
  ['repair', 'Repaired'],
  ['magnets', 'Changed magnets'],
  ['note', 'Other'],
];

const lubeId = (l: CubeLube): string => l.lubeId ?? l.name.trim();
const realLubes = (l: readonly CubeLube[] | undefined): CubeLube[] =>
  (l ?? []).filter((x) => x.lubeId !== undefined || x.name.trim() !== '');

/** True when the lube lists differ (a lube added, removed or its drops changed). */
export const lubesDiffer = (a: CubeSetup, b: CubeSetup): boolean =>
  lubeKeyOf(a.lubes) !== lubeKeyOf(b.lubes);
const lubeKeyOf = (l: readonly CubeLube[] | undefined): string =>
  realLubes(l).map((x) => `${lubeId(x)}\u0000${x.drops}`).join('\u0001');

/** Which kind to pre-select for the edits made so far: a lube edit says Lubed, otherwise Tuned settings. */
export const defaultChangeKind = (base: CubeSetup, draft: CubeSetup): SetupChange =>
  lubesDiffer(base, draft) ? 'lube' : 'settings';

/** Short plain phrases for what changed, e.g. "Tension 4 → 5", "+2 drops DNM-37". */
export function describeChanges(
  model: CubeModel | undefined, base: CubeSetup, draft: CubeSetup, lubes: readonly LubeRow[] = [],
): string[] {
  const out: string[] = [];
  if (model) {
    if (base.versionId !== draft.versionId) {
      out.push(`Version ${versionOf(model, base.versionId).label} → ${versionOf(model, draft.versionId).label}`);
    }
    for (const s of versionOf(model, draft.versionId).settings) {
      const a = base.settings[s.key] ?? s.defaultValue;
      const b = draft.settings[s.key] ?? s.defaultValue;
      if (a !== b) out.push(`${s.label} ${a} → ${b}`);
    }
  }
  const before = new Map(realLubes(base.lubes).map((l) => [lubeId(l), l]));
  const after = new Map(realLubes(draft.lubes).map((l) => [lubeId(l), l]));
  const plural = (n: number) => `${n} drop${n === 1 ? '' : 's'}`;
  for (const [id, l] of after) {
    const old = before.get(id);
    const name = lubeName(l, lubes);
    if (!old) out.push(`+${plural(l.drops)} ${name}`);
    else if (old.drops !== l.drops) out.push(`${name} ${old.drops} → ${plural(l.drops)}`);
  }
  for (const [id, l] of before) if (!after.has(id)) out.push(`Removed ${lubeName(l, lubes)}`);
  return out;
}

/** Switches version; settings that stop applying drop out, new ones appear with defaults, other levels stay. */
export function applyVersionChange(model: CubeModel, setup: CubeSetup, versionId: string): CubeSetup {
  // normaliseSetup rebuilds the lube list from names only, so the entries (with their ids) are put back.
  return withLubes(normaliseSetup(model, { ...setup, versionId }), setup.lubes ?? []);
}

export const applySettingChange = (model: CubeModel, setup: CubeSetup, key: string, value: number): CubeSetup =>
  withLubes(normaliseSetup(model, { ...setup, settings: { ...setup.settings, [key]: value } }), setup.lubes ?? []);

/** Replaces the lube list (use on save); entries without a lube are dropped and drops clamp to 1-99. */
export function applyLubes(setup: CubeSetup, lubes: readonly CubeLube[]): CubeSetup {
  const clean = lubes
    .filter((l) => l.lubeId !== undefined || l.name.trim() !== '')
    .map((l) => ({ ...l, name: l.name.trim(), drops: clampDrops(l.drops) }));
  return withLubes(setup, clean);
}

export const clampDrops = (n: number): number => (Number.isFinite(n) ? Math.min(99, Math.max(1, Math.round(n))) : 1);

const lubeKey = (l: readonly CubeLube[] | undefined): string =>
  (l ?? []).filter((x) => x.lubeId !== undefined || x.name.trim() !== '').map((x) => `${x.lubeId ?? x.name.trim()}\u0000${x.drops}`).join('\u0001');

const sameRecord = <T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (a[k] !== b[k]) return false;
  return true;
};

export const setupDiffers = (a: CubeSetup, b: CubeSetup): boolean =>
  a.versionId !== b.versionId || !sameRecord(a.settings, b.settings) || lubeKey(a.lubes) !== lubeKey(b.lubes);

export const modelOf = (cube: CubeRow): CubeModel | undefined => (cube.modelId ? findModel(cube.modelId) : undefined);

/** "Moyu SuperWeilong V2" or the free brand/name of an unlisted cube. */
export const modelLabel = (cube: CubeRow): string => {
  const m = modelOf(cube);
  return m ? `${m.brand} ${m.name}` : [cube.brand, 'Other cube'].filter(Boolean).join(' · ');
};

/** The setup summary (lube names from the user's lube list), or just the lubes for cubes without a model. */
export const summary = (cube: CubeRow, setup: CubeSetup = cube.setup, lubes: readonly LubeRow[] = []): string => {
  const m = modelOf(cube);
  const lubeText = describeLubeList(setup.lubes, lubes);
  // describeSetup would print the snapshot names (first word only), so it gets the setup without lubes.
  const base = m ? describeSetup(m, withLubes(setup, [])) : '';
  return [base, lubeText].filter(Boolean).join(' · ');
};

/** The lube list with one more entry for the lube (one drop). A lube already on the cube is not added twice. */
export const addLube = (lubes: readonly CubeLube[] | undefined, row: LubeRow): CubeLube[] =>
  (lubes ?? []).some((l) => l.lubeId === row.id) ? [...(lubes ?? [])] : [...(lubes ?? []), lubeEntry(row)];

/** Drops after pressing - or +, kept within 1-99. */
export function stepDrops(drops: number, delta: number): number {
  return clampDrops(drops + delta);
}

/** Index of the next step for an arrow key, clamped; null for other keys. */
export function stepForKey(key: string, value: number, min: number, max: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowUp') return Math.min(max, value + 1);
  if (key === 'ArrowLeft' || key === 'ArrowDown') return Math.max(min, value - 1);
  if (key === 'Home') return min;
  if (key === 'End') return max;
  return null;
}

export const splitArchived = (cubes: readonly CubeRow[]): { live: CubeRow[]; archived: CubeRow[] } => ({
  live: cubes.filter((c) => !c.archived),
  archived: cubes.filter((c) => c.archived),
});

/** `activeCube` without any entry pointing at the cube; null when nothing pointed at it (no change needed). */
export function dropActiveCube(active: Record<string, string> | undefined, cubeId: string): Record<string, string> | null {
  if (!active || !Object.values(active).includes(cubeId)) return null;
  return Object.fromEntries(Object.entries(active).filter(([, id]) => id !== cubeId));
}
