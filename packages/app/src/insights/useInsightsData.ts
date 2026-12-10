/**
 * The solves of every session of one event, live from IndexedDB, as insights
 * input. Phase times (an analysis per solve with moves) are filled in
 * afterwards in small batches so a 600-solve session does not freeze the page.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { EventId } from '@cube/timer';
import type { InsightSolve } from '@cube/insights';
import { db, type SolveRow } from '../data/db.js';
import { toInsightSolve } from './phases.js';

const BATCH = 25;

export function useInsightsData(event: EventId) {
  const rows = useLiveQuery(async () => {
    const ids = await db.sessions.where('event').equals(event).primaryKeys();
    return db.solves.where('sessionId').anyOf(ids).toArray();
  }, [event]);

  const [phased, setPhased] = useState<ReadonlyMap<string, InsightSolve>>(new Map());
  const cache = useRef(new Map<string, InsightSolve>());
  const [pending, setPending] = useState(0);

  // Re-analyse only solves whose moves or penalty changed (the cache key says so).
  useEffect(() => {
    if (!rows) return;
    const key = (s: SolveRow) => `${s.id}|${s.penalty}|${s.timeMs}|${s.reconstruction?.moves.length ?? 0}`;
    const todo = rows.filter((s) => s.reconstruction && !cache.current.has(key(s)));
    let cancelled = false;
    let timer = 0;
    let i = 0;
    const publish = () => {
      const m = new Map<string, InsightSolve>();
      for (const s of rows) {
        const hit = cache.current.get(key(s));
        if (hit) m.set(s.id, hit);
      }
      setPhased(m);
    };
    const step = () => {
      if (cancelled) return;
      for (const s of todo.slice(i, i + BATCH)) cache.current.set(key(s), toInsightSolve(s, true));
      i += BATCH;
      publish();
      setPending(Math.max(0, todo.length - i));
      if (i < todo.length) timer = window.setTimeout(step, 0);
    };
    publish();
    setPending(todo.length);
    if (todo.length) timer = window.setTimeout(step, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rows]);

  const solves = useMemo<InsightSolve[]>(
    () => (rows ?? []).map((s) => phased.get(s.id) ?? toInsightSolve(s, false)),
    [rows, phased],
  );
  return { loaded: rows !== undefined, solves, analysing: pending };
}
