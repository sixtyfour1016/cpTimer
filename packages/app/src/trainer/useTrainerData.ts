/**
 * Everything the trainer knows, live from IndexedDB: the cases read out of
 * every solve that has moves, the drill history and the user's alg sheet.
 */
import { useCallback, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { segment } from '@cube/engine';
import { toSolveRecord } from '@cube/coach';
import { caseStats, observeCases, type CaseRecord, type SheetEntry } from '@cube/trainer';
import { db, newId, type SolveRow } from '../data/db.js';

function casesFromSolve(s: SolveRow): CaseRecord[] {
  if (!s.reconstruction) return [];
  try {
    const record = toSolveRecord({ ...s, reconstruction: s.reconstruction });
    // Archive reconstructions have modelled move times between their real splits. They are
    // used as if measured for now, so the trainer has data to show; pass { timed: false }
    // for archive solves once real timings matter.
    return observeCases(record, segment(record, 'CFOP')).map((o) => ({
      ...o,
      at: s.finishedAt,
      source: 'solve',
    }));
  } catch {
    return []; // a solve whose moves do not parse or solve: nothing to learn from
  }
}

export function useTrainerData() {
  const solves = useLiveQuery(() => db.solves.filter((s) => s.reconstruction !== undefined).toArray(), []);
  const drills = useLiveQuery(() => db.drills.toArray(), []);
  const sheetRows = useLiveQuery(() => db.algSheet.toArray(), []);

  const fromSolves = useMemo(() => (solves ?? []).flatMap(casesFromSolve), [solves]);
  const records = useMemo(() => [...fromSolves, ...(drills ?? [])], [fromSolves, drills]);
  const stats = useMemo(() => caseStats(records), [records]);
  const sheet = useMemo(() => new Map((sheetRows ?? []).map((e) => [e.caseId, e])), [sheetRows]);

  const setEntry = useCallback((caseId: string, patch: Partial<Omit<SheetEntry, 'caseId'>>) => {
    void db.transaction('rw', db.algSheet, async () => {
      const current = (await db.algSheet.get(caseId)) ?? { caseId };
      const next: SheetEntry = { ...current, ...patch };
      for (const k of Object.keys(next) as (keyof SheetEntry)[]) if (next[k] === undefined) delete next[k];
      // Nothing left but the id: no entry at all.
      if (Object.keys(next).length === 1) await db.algSheet.delete(caseId);
      else await db.algSheet.put(next);
    });
  }, []);

  const addDrill = useCallback((record: Omit<CaseRecord, 'source'>) => {
    void db.drills.add({ ...record, source: 'drill', id: newId() });
  }, []);

  return {
    loaded: solves !== undefined && drills !== undefined && sheetRows !== undefined,
    solveCount: solves?.length ?? 0,
    stats,
    sheet,
    setEntry,
    addDrill,
  };
}
