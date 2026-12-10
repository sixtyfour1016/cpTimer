/**
 * The lube catalogue (made up but plausible, no brand assets), helpers to read and describe the
 * lubes on a cube, and the migration from the older "name + drops" lube entries to lube ids.
 */
import { migrateCube } from './catalogue.js';
import type { CubeLube, CubeRow, CubeSetup, LubeKind, LubeModel, LubeRow } from './types.js';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** "DNM-37", "Traxxas Oil 50k": the brand is left out when the name already starts with it. */
export const lubeLabel = (m: Pick<LubeModel, 'brand' | 'name'>): string =>
  m.name.toLowerCase().startsWith(m.brand.toLowerCase()) ? m.name : `${m.brand} ${m.name}`;

const lube = (brand: string, name: string, kind: LubeKind, viscosity?: string, notes?: string): LubeModel => ({
  id: slug(lubeLabel({ brand, name })), brand, name, kind, ...(viscosity && { viscosity }), ...(notes && { notes }),
});

export const LUBE_CATALOGUE: readonly LubeModel[] = [
  // DNM
  lube('DNM', 'DNM-37', 'silicone', '37', 'Thin and fast; the usual core lube.'),
  lube('DNM', 'DNM-82', 'silicone', '82', 'Medium; a little more control.'),
  lube('DNM', 'DNM-84', 'silicone', '84', 'Thick and slow; for a heavier feel.'),
  lube('DNM', 'DNM-37 Plus', 'silicone', '37', 'DNM-37 in a tougher mix.'),
  // Weight
  lube('Weight', 'Weight 3', 'silicone', '3 wt', 'Very light.'),
  lube('Weight', 'Weight 5', 'silicone', '5 wt', 'Light, common for speed.'),
  lube('Weight', 'Weight 7', 'silicone', '7 wt', 'Medium.'),
  // Cubicle
  lube('Cubicle', 'Lubicle 1', 'silicone', 'light'),
  lube('Cubicle', 'Lubicle 2', 'silicone', 'medium'),
  lube('Cubicle', 'Lubicle 3', 'silicone', 'heavy'),
  lube('Cubicle', 'Lubicle Silk', 'silicone', 'light'),
  lube('Cubicle', 'Lubicle Elixir', 'silicone', 'medium'),
  // Other cubing brands
  lube('Martian', 'Martian Lube', 'silicone', 'light'),
  lube('Maru', 'Maru Lube', 'silicone', 'light'),
  lube('Angstrom', 'Angstrom Lube', 'silicone', 'light'),
  lube('Breakin', 'Breakin Lube', 'silicone', 'light', 'For breaking in a new cube.'),
  // Traxxas differential oils (silicone, by viscosity in cSt)
  lube('Traxxas', 'Oil 10k', 'oil', '10000 cSt'),
  lube('Traxxas', 'Oil 30k', 'oil', '30000 cSt'),
  lube('Traxxas', 'Oil 50k', 'oil', '50000 cSt'),
  lube('Traxxas', 'Oil 100k', 'oil', '100000 cSt'),
  // Generic silicone oils
  lube('Generic', 'Silicone oil 100 cSt', 'oil', '100 cSt'),
  lube('Generic', 'Silicone oil 350 cSt', 'oil', '350 cSt'),
  lube('Generic', 'Silicone oil 1000 cSt', 'oil', '1000 cSt'),
  lube('Generic', 'Silicone oil 5000 cSt', 'oil', '5000 cSt'),
  lube('Generic', 'Silicone grease', 'grease', undefined, 'Sticky; for stiff or loud cubes.'),
  lube('Generic', 'Water-based lube', 'water-based', undefined, 'Washes off; for a quick fix.'),
  // Hardware-store lubricants people use
  lube('Tri-Flow', 'Superior Lubricant', 'oil', undefined, 'PTFE oil; can attract dust.'),
  lube('Super Lube', 'Synthetic Oil', 'oil', 'light'),
  lube('Super Lube', 'Silicone Grease', 'grease'),
  lube('Dow Corning', 'DC 111 Grease', 'grease', undefined, 'Heavy silicone grease.'),
  lube('Finish Line', 'Dry Teflon', 'other', undefined, 'Wax-like dry film.'),
  lube('WD-40', 'Multi-Use', 'oil', undefined, 'Not recommended: it thins and can harm plastic.'),
  lube('Vaseline', 'Petroleum Jelly', 'grease', undefined, 'A last resort.'),
];

export const findLube = (id: string): LubeModel | undefined => LUBE_CATALOGUE.find((m) => m.id === id);

export const KIND_LABELS: Readonly<Record<LubeKind, string>> = {
  silicone: 'Silicone',
  oil: 'Oil',
  grease: 'Grease',
  'water-based': 'Water-based',
  other: 'Other',
};
export const LUBE_KINDS = Object.keys(KIND_LABELS) as LubeKind[];

/** Catalogue lubes matching every word of the query in brand, name, kind or viscosity. */
export function searchLubes(query: string): LubeModel[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...LUBE_CATALOGUE];
  return LUBE_CATALOGUE.filter((m) => {
    const hay = `${m.brand} ${m.name} ${KIND_LABELS[m.kind]} ${m.viscosity ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** What the viscosity wording in the lube lists means (shown as a legend and in row tooltips). */
export const VISCOSITY_LEGEND =
  'Viscosity: a plain number is the maker\'s grade, "wt" is a weight class, "cSt" is centistokes. Higher is thicker in every case.';

/** "viscosity 37", "3 wt (light)", "10000 cSt", "light viscosity": one phrase whatever unit the user typed. */
export function viscosityText(v: string): string {
  const t = v.trim();
  if (/^\d+(\.\d+)?$/.test(t)) return `viscosity ${t}`;
  const wt = /^(\d+(?:\.\d+)?)\s*wt$/i.exec(t);
  if (wt) {
    const n = Number(wt[1]);
    return `${wt[1]} wt (${n <= 5 ? 'light' : n <= 8 ? 'medium' : 'heavy'})`;
  }
  if (/csts?$/i.test(t)) return t;
  return /^(light|medium|heavy)$/i.test(t) ? `${t.toLowerCase()} viscosity` : t;
}

/** "Silicone, viscosity 37": the kind and viscosity of a lube, for list rows. */
export const lubeDetail = (m: Pick<LubeModel, 'kind' | 'viscosity'>): string =>
  [m.kind ? KIND_LABELS[m.kind] : '', m.viscosity ? viscosityText(m.viscosity) : ''].filter(Boolean).join(', ');

/** A user lube row from a catalogue model (name defaults to the model's label). */
export function lubeFromModel(m: LubeModel, id: string, now: number): LubeRow {
  return {
    id, modelId: m.id, name: lubeLabel(m), brand: m.brand, kind: m.kind,
    ...(m.viscosity && { viscosity: m.viscosity }), createdAt: now,
  };
}

// ---- reading lubes off a setup -----------------------------------------------------------

const clampDrops = (n: unknown): number => {
  const d = Number(n);
  return Number.isFinite(d) ? Math.min(99, Math.max(1, Math.round(d))) : 1;
};

/** Tolerant: entries with a lube id or a name, legacy single `lube` strings, drops clamped to 1-99. */
export function readLubes(raw: unknown): CubeLube[] {
  const r = (raw ?? {}) as { lubes?: unknown; lube?: unknown };
  const out: CubeLube[] = [];
  if (Array.isArray(r.lubes)) {
    for (const l of r.lubes as unknown[]) {
      const e = (l ?? {}) as { lubeId?: unknown; name?: unknown; drops?: unknown };
      const lubeId = typeof e.lubeId === 'string' && e.lubeId ? e.lubeId : undefined;
      const name = typeof e.name === 'string' ? e.name.trim() : '';
      if (lubeId || name) out.push({ ...(lubeId && { lubeId }), name, drops: clampDrops(e.drops) });
    }
  } else if (typeof r.lube === 'string' && r.lube.trim()) {
    out.push({ name: r.lube.trim(), drops: 1 });
  }
  return out;
}

/** The setup with its lube list replaced (removed when empty). */
export function withLubes<T extends Pick<CubeSetup, 'lubes'>>(setup: T, lubes: readonly CubeLube[]): T {
  const { lubes: _, ...rest } = setup;
  return (lubes.length > 0 ? { ...rest, lubes: [...lubes] } : rest) as T;
}

/** Current name of a lube entry: the user's lube if it still exists, else the snapshot, else "removed lube". */
export function lubeName(l: CubeLube, rows: readonly LubeRow[]): string {
  const row = l.lubeId === undefined ? undefined : rows.find((r) => r.id === l.lubeId);
  return row?.name ?? (l.name.trim() || 'removed lube');
}

/** "DNM-37 ×2, Martian Lube ×3". Names come from the lube list, falling back to each entry's snapshot. */
export const describeLubeList = (lubes: readonly CubeLube[] | undefined, rows: readonly LubeRow[]): string =>
  (lubes ?? []).map((l) => `${lubeName(l, rows)} ×${l.drops}`).join(', ');

/** An entry for a lube: id, snapshot name and drops. */
export const lubeEntry = (row: LubeRow, drops = 1): CubeLube => ({ lubeId: row.id, name: row.name, drops });

/** Refreshes snapshot names from the lube list; entries whose lube is gone keep the old name. */
export const snapshotLubes = (lubes: readonly CubeLube[], rows: readonly LubeRow[]): CubeLube[] =>
  lubes.map((l) => ({ ...l, name: lubeName(l, rows) }));

/** Cubes whose current setup uses the lube. */
export const cubesUsing = (lubeId: string, cubes: readonly CubeRow[]): CubeRow[] =>
  cubes.filter((c) => (c.setup.lubes ?? []).some((l) => l.lubeId === lubeId));

// ---- migration ---------------------------------------------------------------------------

/** The same legacy name always gets the same id, so migrating twice (or on two devices) makes one lube. */
export const legacyLubeId = (name: string): string => `lube-${slug(name) || 'unnamed'}`;

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

const modelByName = (name: string): LubeModel | undefined =>
  LUBE_CATALOGUE.find((m) => sameName(lubeLabel(m), name) || sameName(m.name, name));

interface Resolved { lubes: CubeLube[]; created: LubeRow[]; legacy: boolean }

/**
 * Gives every entry a lube id. Entries without one are matched by name (case-insensitive) to a row in
 * `rows` or `created`; with `create`, a missing one becomes a new row linked to the catalogue when the
 * name matches. Without `create`, unmatched entries keep only their name.
 */
export function resolveLubes(
  lubes: readonly CubeLube[], rows: readonly LubeRow[], create: boolean, now: number, created: LubeRow[] = [],
): Resolved {
  let legacy = false;
  const out: CubeLube[] = [];
  for (const l of lubes) {
    if (l.lubeId !== undefined) { out.push(l); continue; }
    legacy = true;
    const known = [...rows, ...created];
    let row = known.find((r) => sameName(r.name, l.name)) ?? known.find((r) => r.id === legacyLubeId(l.name));
    if (!row && create) {
      const m = modelByName(l.name);
      row = m
        ? { ...lubeFromModel(m, legacyLubeId(l.name), now), name: l.name.trim() }
        : { id: legacyLubeId(l.name), modelId: null, name: l.name.trim(), createdAt: now };
      created.push(row);
    }
    out.push(row ? { lubeId: row.id, name: l.name, drops: l.drops } : l);
  }
  return { lubes: out, created, legacy };
}

/**
 * A cube in the current shape: legacy options converted (catalogue `migrateCube`) and every lube entry
 * in its setup and log tied to a lube id. `created` are lube rows to add; `legacy` says whether the
 * stored cube needs rewriting.
 */
export function migrateCubeLubes(
  raw: CubeRow, rows: readonly LubeRow[], now: number, created: LubeRow[] = [],
): { cube: CubeRow; created: LubeRow[]; legacy: boolean } {
  const base = migrateCube(raw);
  let legacy = false;
  const fix = <T extends CubeSetup>(migrated: T, rawSetup: unknown): T => {
    const r = resolveLubes(readLubes(rawSetup), rows, true, now, created);
    legacy ||= r.legacy;
    return withLubes(migrated, r.lubes);
  };
  const cube: CubeRow = {
    ...base,
    setup: fix(base.setup, raw.setup),
    log: base.log.map((e, i) => ({ ...e, setup: fix(e.setup, raw.log?.[i]?.setup) })),
  };
  return { cube, created, legacy };
}

/** Rows the migration made that are not in `rows` yet, one per id. */
export const newRowsOnly = (created: readonly LubeRow[], rows: readonly LubeRow[]): LubeRow[] => {
  const have = new Set(rows.map((r) => r.id));
  const out: LubeRow[] = [];
  for (const r of created) if (!have.has(r.id) && !out.some((o) => o.id === r.id)) out.push(r);
  return out;
};

/** Cubes as stored, converted to the current shape in memory, with lube names taken from the lube list. */
export function readCubes(raw: readonly CubeRow[], rows: readonly LubeRow[], now = Date.now()): {
  cubes: CubeRow[];
  /** Lube rows the conversion needs that do not exist yet. */
  created: LubeRow[];
  /** Whether any stored cube is in the old shape and should be rewritten. */
  legacy: boolean;
} {
  const created: LubeRow[] = [];
  let legacy = false;
  const cubes = raw.map((c) => {
    const r = migrateCubeLubes(c, rows, now, created);
    legacy ||= r.legacy;
    const lubes = r.cube.setup.lubes;
    return lubes ? { ...r.cube, setup: withLubes(r.cube.setup, snapshotLubes(lubes, [...rows, ...created])) } : r.cube;
  });
  return { cubes, created: newRowsOnly(created, rows), legacy };
}
