import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import {
  EDGE_SHARE,
  dockAtEdge,
  dockPanel,
  dividerToward,
  edgeAt,
  equaliseSplit,
  movePanel,
  previewBox,
  resizeDivider,
  zoneAt,
  type Box,
  type Node,
  type PanelId,
  type Path,
  type Side,
  type Zone,
} from './model.js';

/** Where a drag would drop: onto a side or the middle of a panel, or onto an edge of the workspace. */
export type Drop =
  | { kind: 'panel'; target: PanelId; zone: Zone; target_box: Box; preview: Box }
  | { kind: 'edge'; side: Side; preview: Box };

export interface Drag {
  id: PanelId;
  x: number;
  y: number;
  drop: Drop | null;
}

interface DividerDrag {
  path: Path;
  index: number;
  axis: 'row' | 'col';
  start: number;
  /** Pixels the split's children share (its size less the gaps). */
  space: number;
  pointerId: number;
}

interface Options {
  /** The workspace element; its panels are the `.panel` elements inside. */
  rootRef: RefObject<HTMLElement | null>;
  layout: Node;
  onCommit: (layout: Node) => void;
}

/** How close to the workspace edge counts as docking there, in pixels. */
const EDGE_REACH = 28;
const KEY_STEP = 0.02;

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/** The drop under a point, and the area the dropped panel would take. */
function dropAt(root: HTMLElement, dragId: PanelId, x: number, y: number): Drop | null {
  const area = boxOf(root);
  const side = edgeAt(area, x, y, EDGE_REACH);
  if (side) {
    const share = EDGE_SHARE[side === 'left' || side === 'right' ? 'row' : 'col'];
    return { kind: 'edge', side, preview: previewBox(area, side, share) };
  }
  for (const el of root.querySelectorAll<HTMLElement>('.panel[data-panel]')) {
    const box = boxOf(el);
    const inside = x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height;
    if (!inside) continue;
    const target = el.dataset.panel as PanelId;
    if (target === dragId) return null;
    const zone = zoneAt(box, x, y);
    return { kind: 'panel', target, zone, target_box: box, preview: previewBox(box, zone) };
  }
  return null;
}

/**
 * Pointer and keyboard editing of the layout. Dragging a title bar docks the
 * panel where it is dropped; dragging a divider resizes live (`draft`) and
 * applies on release. Nothing is ever rejected: every drop is a valid layout.
 */
export function useGestures({ rootRef, layout, onCommit }: Options) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [draft, setDraft] = useState<Node | null>(null);
  const [resizing, setResizing] = useState<string | null>(null);
  const dragging = useRef<{ id: PanelId; pointerId: number } | null>(null);
  const dividing = useRef<DividerDrag | null>(null);
  // Latest values, readable in the pointer-up handler without waiting for a render.
  const dropRef = useRef<Drop | null>(null);
  const draftRef = useRef<Node | null>(null);

  const end = useCallback(() => {
    dragging.current = null;
    dividing.current = null;
    dropRef.current = null;
    draftRef.current = null;
    setDrag(null);
    setDraft(null);
    setResizing(null);
  }, []);

  /** Abandons a gesture in progress; false if there was none. */
  const cancel = useCallback(() => {
    if (!dragging.current && !dividing.current) return false;
    end();
    return true;
  }, [end]);

  const capture = (e: PointerEvent<HTMLElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer is already gone (or synthetic); the gesture still works while it stays over the element.
    }
  };

  // ---- title bars -------------------------------------------------------------------

  const titleProps = (id: PanelId) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || dragging.current || dividing.current) return;
      e.preventDefault();
      capture(e);
      dragging.current = { id, pointerId: e.pointerId };
      setDrag({ id, x: e.clientX, y: e.clientY, drop: null });
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = dragging.current;
      const root = rootRef.current;
      if (!g || !root || e.pointerId !== g.pointerId) return;
      const drop = dropAt(root, g.id, e.clientX, e.clientY);
      dropRef.current = drop;
      setDrag({ id: g.id, x: e.clientX, y: e.clientY, drop });
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const g = dragging.current;
      if (!g || e.pointerId !== g.pointerId) return;
      const drop = dropRef.current;
      end();
      if (!drop) return;
      const next =
        drop.kind === 'edge' ? dockAtEdge(layout, g.id, drop.side) : dockPanel(layout, g.id, drop.target, drop.zone);
      if (next !== layout) onCommit(next);
    },
    onPointerCancel: end,
  });

  // ---- dividers -------------------------------------------------------------------------

  const dividerProps = (path: Path, index: number, axis: 'row' | 'col') => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0 || dragging.current || dividing.current) return;
      const splitEl = e.currentTarget.closest('.split');
      if (!splitEl) return;
      e.preventDefault();
      capture(e);
      const box = boxOf(splitEl);
      const css = getComputedStyle(splitEl);
      const gap = parseFloat(axis === 'row' ? css.columnGap : css.rowGap) || 0;
      const count = splitEl.children.length;
      dividing.current = {
        path,
        index,
        axis,
        start: axis === 'row' ? e.clientX : e.clientY,
        space: (axis === 'row' ? box.width : box.height) - gap * (count - 1),
        pointerId: e.pointerId,
      };
      setResizing(path.join('.') + '/' + index);
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const g = dividing.current;
      if (!g || e.pointerId !== g.pointerId || g.space <= 0) return;
      const delta = ((g.axis === 'row' ? e.clientX : e.clientY) - g.start) / g.space;
      const next = resizeDivider(layout, g.path, g.index, delta);
      draftRef.current = next === layout ? null : next;
      setDraft(draftRef.current);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const g = dividing.current;
      if (!g || e.pointerId !== g.pointerId) return;
      const resized = draftRef.current;
      end();
      if (resized) onCommit(resized);
    },
    onPointerCancel: end,
    onDoubleClick: () => {
      const next = equaliseSplit(layout, path);
      if (next !== layout) onCommit(next);
    },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      const keys = axis === 'row' ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 };
      const step = (keys as Partial<Record<string, number>>)[e.key];
      if (!step) return;
      e.preventDefault();
      const next = resizeDivider(layout, path, index, step * KEY_STEP);
      if (next !== layout) onCommit(next);
    },
  });

  // ---- keyboard on a title bar -----------------------------------------------------------------

  const onTitleKey = (id: PanelId) => (e: KeyboardEvent<HTMLElement>) => {
    const side = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' } as const)[
      e.key as 'ArrowLeft'
    ];
    if (!side) return;
    e.preventDefault();
    if (e.shiftKey) {
      const divider = dividerToward(layout, id, side);
      if (!divider) return;
      const sign = side === 'left' || side === 'top' ? -1 : 1;
      const next = resizeDivider(layout, divider.path, divider.index, sign * KEY_STEP);
      if (next !== layout) onCommit(next);
      return;
    }
    const next = movePanel(layout, id, side);
    if (next !== layout) onCommit(next);
  };

  return { drag, draft, resizing, cancel, titleProps, dividerProps, onTitleKey };
}

export type Gestures = ReturnType<typeof useGestures>;
