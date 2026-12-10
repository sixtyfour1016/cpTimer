import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { EventId, Solve } from '@cube/timer';
import { db } from '../data/db.js';
import { summariseEvents, type EventSummary } from './eventSummaries.js';

/** Every event you have timed, summarised; undefined while loading. */
export function useEventSummaries(): EventSummary[] | undefined {
  const data = useLiveQuery(async () => {
    const [sessions, solves] = await Promise.all([db.sessions.toArray(), db.solves.toArray()]);
    const eventOf = new Map(sessions.map((s) => [s.id, s.event as EventId]));
    const by = new Map<EventId, Solve[]>();
    for (const s of solves) {
      const e = eventOf.get(s.sessionId);
      if (!e) continue;
      (by.get(e) ?? by.set(e, []).get(e)!).push(s);
    }
    return [...by].map(([event, list]) => ({ event, solves: list }));
  }, []);
  return useMemo(() => (data ? summariseEvents(data, Date.now()) : undefined), [data]);
}
