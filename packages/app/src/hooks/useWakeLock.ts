import { useEffect } from 'react';

/**
 * Keeps the screen on while enabled and the page is visible. Browsers drop
 * the lock when the tab is hidden, so it is re-requested on return.
 * Silently does nothing where the Screen Wake Lock API is missing.
 */
export function useWakeLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || lock) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (disposed) void next.release();
        else {
          lock = next;
          next.addEventListener('release', () => {
            if (lock === next) lock = null;
          });
        }
      } catch {
        // Denied (battery saver, no user gesture yet): try again on the next visibility change.
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', acquire);
    window.addEventListener('pointerdown', acquire);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', acquire);
      window.removeEventListener('pointerdown', acquire);
      void lock?.release();
    };
  }, [enabled]);
}
