/**
 * Each page has its own address, so it can be linked, bookmarked and reloaded,
 * and the browser's Back and Forward buttons move between pages:
 *
 *   /           the timer
 *
 * An open solve stays as a fragment on top of any page (`#solve/<id>`, see
 * useSolveRoute). Retired page addresses and the old `#themes` fragment are
 * replaced by the timer address. Paths are relative to the app's base URL.
 */
import { useEffect } from 'react';

export type View = 'timer';

export const VIEW_PATHS: Record<View, string> = {
  timer: '',
};

export const VIEW_TITLES: Record<View, string> = {
  timer: 'cpTimer',
};

const base = (): string => {
  const b = import.meta.env?.BASE_URL ?? '/';
  return b.endsWith('/') ? b : `${b}/`;
};

/** The address of a page. */
export const pathFor = (view: View, root = base()): string => root + VIEW_PATHS[view];

/** The page an address names, or null when it names none (the caller sends it home). */
export function viewFromPath(pathname: string, root = base()): View | null {
  if (!pathname.startsWith(root) && `${pathname}/` !== root) return null;
  const rest = pathname.slice(root.length).replace(/\/+$/, '');
  const hit = (Object.keys(VIEW_PATHS) as View[]).find((v) => VIEW_PATHS[v] === rest);
  return hit ?? null;
}

/** Where to send an address: its page, and the address to show instead when it is not the page's own. */
export function resolve(pathname: string, hash: string, root = base()): { view: View; replace: string | null } {
  if (hash === '#themes') return { view: 'timer', replace: pathFor('timer', root) };
  const view = viewFromPath(pathname, root);
  if (view === null) return { view: 'timer', replace: pathFor('timer', root) + hash };
  return { view, replace: null };
}

export function useViewRoute(): void {
  useEffect(() => {
    const sync = () => {
      const r = resolve(location.pathname, location.hash);
      if (r.replace) history.replaceState(history.state, '', r.replace);
      document.title = VIEW_TITLES[r.view];
    };
    sync();
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
}
