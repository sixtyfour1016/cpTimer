/** The user's lubes: storage and the one-time conversion of older cube setups to lube ids. */
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, newId } from '../data/db.js';
import { migrateCubeLubes, newRowsOnly } from './lubes.js';
import type { CubeRow, LubeRow } from './types.js';

/** Every lube, newest first, archived ones included. */
export function useLubes(): LubeRow[] {
  return useLiveQuery(() => db.lubes.orderBy('createdAt').reverse().toArray(), []) ?? [];
}

export const saveLube = (lube: LubeRow): Promise<void> => db.lubes.put(lube).then(() => undefined);

/** A new lube with an id and a creation time. */
export const newLube = (partial: Partial<LubeRow> & Pick<LubeRow, 'name'>): LubeRow => ({
  modelId: null,
  ...partial,
  id: partial.id ?? newId(),
  createdAt: partial.createdAt ?? Date.now(),
});

export const archiveLube = (id: string, archived: boolean): Promise<number> => db.lubes.update(id, { archived });

/** Removes a lube. Cubes and solves that used it keep its name from their snapshot. */
export const deleteLube = (id: string): Promise<void> => db.lubes.delete(id);

/** Writes the lube rows and cubes the old-shape conversion produced. Safe to run twice: ids are derived from names. */
export async function persistLubeMigration(): Promise<void> {
  await db.transaction('rw', db.cubes, db.lubes, async () => {
    const rows = await db.lubes.toArray();
    const raw = await db.cubes.toArray();
    const created: LubeRow[] = [];
    const changed: CubeRow[] = [];
    for (const c of raw) {
      const r = migrateCubeLubes(c, rows, Date.now(), created);
      if (r.legacy) changed.push(r.cube);
    }
    const fresh = newRowsOnly(created, rows);
    if (fresh.length > 0) await db.lubes.bulkPut(fresh);
    if (changed.length > 0) await db.cubes.bulkPut(changed);
  });
}

/** Runs the conversion once when `legacy` turns true. */
export function useLubeMigration(legacy: boolean): void {
  useEffect(() => {
    if (legacy) void persistLubeMigration();
  }, [legacy]);
}
