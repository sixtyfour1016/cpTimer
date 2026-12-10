import { useEffect, useRef, useState, type RefObject } from 'react';

/** The element's width in CSS pixels, kept current, so SVG charts draw at 1:1 scale. */
export function useWidth<T extends Element>(initial = 520): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry!.contentRect.width);
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}
