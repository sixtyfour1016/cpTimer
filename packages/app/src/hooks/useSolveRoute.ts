/**
 * The open solve lives in the address: `#solve/<id>`. A reload keeps the solve's page open, and the
 * browser's Back button closes it. The close button clears the route in place so a deep-linked solve
 * can never send the user back out of the site. Stepping to another solve replaces the route entry.
 */
import { useCallback, useEffect, useState } from 'react';

const PREFIX = '#solve/';

function readRoute(): string | null {
  const h = location.hash;
  return h.startsWith(PREFIX) && h.length > PREFIX.length ? decodeURIComponent(h.slice(PREFIX.length)) : null;
}

/** Remove the solve fragment in place; the close button must never traverse out of this origin. */
export function leaveSolveRoute(
  routeHistory: Pick<History, 'replaceState'> = history,
  routeLocation: Pick<Location, 'pathname' | 'search'> = location,
): void {
  routeHistory.replaceState(null, '', routeLocation.pathname + routeLocation.search);
}

export function useSolveRoute(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState<string | null>(readRoute);
  useEffect(() => {
    const sync = () => setId(readRoute());
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const go = useCallback((next: string | null) => {
    const current = readRoute();
    setId(next);
    if (next === current) return;
    if (next === null) {
      leaveSolveRoute();
      return;
    }
    const url = PREFIX + encodeURIComponent(next);
    if (current === null) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }, []);

  return [id, go];
}
