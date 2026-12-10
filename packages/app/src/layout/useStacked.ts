import { useSyncExternalStore } from 'react';

/** Matches the stylesheet's phone breakpoint, where the screen stacks and layouts do not apply. */
const QUERY = '(max-width: 800px)';

const subscribe = (notify: () => void) => {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', notify);
  return () => list.removeEventListener('change', notify);
};

export const useStacked = (): boolean =>
  useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
