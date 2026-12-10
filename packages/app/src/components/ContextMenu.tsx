import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './ContextMenu.css';

export type ContextMenuEntry =
  | { kind?: 'item'; label: string; onSelect: () => void; checked?: boolean; danger?: boolean; disabled?: boolean }
  | { kind: 'separator' }
  | { kind: 'label'; label: string };

interface Props {
  /** Pointer position in viewport coordinates. */
  x: number;
  y: number;
  items: readonly ContextMenuEntry[];
  onClose: () => void;
}

const MARGIN = 8;

/** Top-left for a box of the given size placed at (x, y), kept fully inside the viewport. */
export function clampToViewport(
  x: number,
  y: number,
  width: number,
  height: number,
  viewW: number,
  viewH: number,
  margin = MARGIN,
): { left: number; top: number } {
  const left = Math.max(margin, Math.min(x, viewW - width - margin));
  const top = Math.max(margin, Math.min(y, viewH - height - margin));
  return { left, top };
}

/** A right-click style menu at the pointer. Closes on Escape, outside press, scroll, blur or choosing an item. */
export function ContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPos(clampToViewport(x, y, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight));
    el.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true });
  }, [x, y]);

  useEffect(() => {
    const away = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const close = () => onClose();
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('contextmenu', away, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('contextmenu', away, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [onClose]);

  const move = (e: React.KeyboardEvent) => {
    const els = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
    if (els.length === 0) return;
    const at = els.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === 'ArrowDown') next = (at + 1) % els.length;
    else if (e.key === 'ArrowUp') next = (at <= 0 ? els.length : at) - 1;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = els.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onClose();
      return;
    }
    if (next !== null) {
      e.preventDefault();
      els[next]!.focus();
    }
  };

  return createPortal(
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onKeyDown={move}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, i) => {
        if (item.kind === 'separator') return <div key={i} className="context-menu-separator" role="separator" />;
        if (item.kind === 'label') {
          return (
            <div key={i} className="context-menu-label" role="presentation">
              {item.label}
            </div>
          );
        }
        return (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={item.danger ? 'context-menu-item danger' : 'context-menu-item'}
            aria-disabled={item.disabled || undefined}
            aria-checked={item.checked === undefined ? undefined : item.checked}
            tabIndex={-1}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onSelect();
            }}
          >
            <span className="context-menu-check" aria-hidden="true">
              {item.checked ? '✓' : ''}
            </span>
            {item.label}
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
