/** The user's cubes: storage, the active cube per event, and the setup log. */
import { useLiveQuery } from 'dexie-react-hooks';
import type { EventId } from '@cube/timer';
import { db, newId } from '../data/db.js';
import type { Settings } from '../data/settings.js';
import { readCubes } from './lubes.js';
import { useLubeMigration } from './lubes-store.js';
import type { CubeRow, CubeSetup, SetupChange } from './types.js';

/** Every cube, newest first, archived ones included. */
export function useCubes(): CubeRow[] {
  const read = useLiveQuery(async () => {
    const [raw, rows] = await Promise.all([db.cubes.orderBy('createdAt').reverse().toArray(), db.lubes.toArray()]);
    const { cubes, legacy } = readCubes(raw, rows);
    return { cubes, legacy };
  }, []);
  // Old cubes (lube names instead of lube ids) are rewritten once; until then they read the same.
  useLubeMigration(read?.legacy ?? false);
  return read?.cubes ?? [];
}

export const saveCube = (cube: CubeRow): Promise<void> => db.cubes.put(cube).then(() => undefined);

const EMPTY_SETUP: CubeSetup = { settings: {} };

/** A new cube with an id, a creation time and an empty log. */
export function newCube(partial: Partial<CubeRow> & Pick<CubeRow, 'name' | 'event'>): CubeRow {
  return {
    modelId: null,
    setup: EMPTY_SETUP,
    log: [],
    ...partial,
    id: partial.id ?? newId(),
    createdAt: partial.createdAt ?? Date.now(),
  };
}

/** The cube with one more log entry; its current setup becomes the entry's. Pure. */
export function withLogEntry(cube: CubeRow, kind: SetupChange, note: string, setup: CubeSetup, at: number): CubeRow {
  return { ...cube, setup, log: [...cube.log, { at, kind, note, setup }] };
}

/** Appends a dated entry to a cube's log and makes its setup the cube's current one. */
export async function logChange(cubeId: string, kind: SetupChange, note: string, setup: CubeSetup): Promise<void> {
  await db.transaction('rw', db.cubes, async () => {
    const cube = await db.cubes.get(cubeId);
    if (cube) await db.cubes.put(withLogEntry(cube, kind, note, setup, Date.now()));
  });
}

export const archiveCube = (id: string, archived: boolean): Promise<number> => db.cubes.update(id, { archived });

/** Removes a cube. Solves keep the setup snapshot they were stored with. */
export const deleteCube = (id: string): Promise<void> => db.cubes.delete(id);

/** The cube in use for an event, if it still exists, is not archived and is for that event. */
export function activeCubeFor(
  settings: Pick<Settings, 'activeCube'>,
  event: EventId,
  cubes: readonly CubeRow[],
): CubeRow | undefined {
  const id = settings.activeCube?.[event];
  const cube = id === undefined ? undefined : cubes.find((c) => c.id === id);
  return cube && !cube.archived && cube.event === event ? cube : undefined;
}

/** `settings.activeCube` with the event's cube set (or cleared with null). */
export const withActiveCube = (
  settings: Pick<Settings, 'activeCube'>,
  event: EventId,
  cubeId: string | null,
): Record<string, string> => {
  const { [event]: _, ...rest } = settings.activeCube ?? {};
  return cubeId === null ? rest : { ...rest, [event]: cubeId };
};

/** The fields a solve stores about its cube: the id and a copy of the setup. Empty without a cube. */
export function cubeFieldsOf(cube: CubeRow | undefined): { cubeId?: string; cubeSetup?: CubeSetup } {
  return cube ? { cubeId: cube.id, cubeSetup: structuredCloneSetup(cube.setup) } : {};
}

const structuredCloneSetup = (s: CubeSetup): CubeSetup => ({
  ...(s.versionId !== undefined && { versionId: s.versionId }),
  settings: { ...s.settings },
  ...(s.lubes && s.lubes.length > 0 && { lubes: s.lubes.map((l) => ({ ...l })) }),  // lubeId + name + drops
});
