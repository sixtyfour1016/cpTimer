import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Modal.js";
import type { IconName } from "./Modal.js";
import "./Select.css";

export interface SelectOption {
  value: string;
  label: string;
  /** Small secondary text, shown right-aligned in the row. */
  hint?: string;
  /** Options with the same group sit under one heading; keep them adjacent. */
  group?: string;
  /** A CSS font stack: a font picker shows a sample of each font beside its name. */
  font?: string;
}

export interface SelectAction {
  id: string;
  label: string;
  /** Leading icon; actions read as commands, not choices. */
  icon?: IconName;
  onSelect: () => void;
}

export interface SelectHandle {
  open: () => void;
  focus: () => void;
}

interface Props {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Accessible name of the control. */
  label: string;
  title?: string;
  /** Rows after a divider that run something instead of choosing a value. */
  actions?: readonly SelectAction[];
  /** Show a search box; by default only when there are more than 8 options. */
  searchable?: boolean;
  className?: string;
}

const SEARCH_THRESHOLD = 8;

type Row =
  | { kind: "heading"; key: string; label: string }
  | { kind: "option"; key: string; id: string; option: SelectOption }
  | { kind: "action"; key: string; id: string; action: SelectAction };

/** Options whose label or hint contains every word of the query, in original order. */
export function filterOptions(
  options: readonly SelectOption[],
  query: string,
): SelectOption[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((o) => {
    const hay = `${o.label} ${o.hint ?? ""} ${o.value}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export const Select = forwardRef<SelectHandle, Props>(function Select(
  {
    value,
    options,
    onChange,
    label,
    title,
    actions = [],
    searchable,
    className,
  },
  ref,
) {
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    minWidth: number;
    maxHeight: number;
  } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const listEl = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });

  const hasSearch = searchable ?? options.length > SEARCH_THRESHOLD;
  const selected = options.find((o) => o.value === value);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let group: string | undefined;
    for (const o of filterOptions(options, hasSearch ? query : "")) {
      if (o.group !== undefined && o.group !== group)
        out.push({ kind: "heading", key: `h:${o.group}`, label: o.group });
      group = o.group;
      out.push({
        kind: "option",
        key: `o:${o.value}`,
        id: `${uid}-o-${o.value}`,
        option: o,
      });
    }
    if (!query || !hasSearch) {
      for (const a of actions)
        out.push({
          kind: "action",
          key: `a:${a.id}`,
          id: `${uid}-a-${a.id}`,
          action: a,
        });
    }
    return out;
  }, [options, actions, query, hasSearch, uid]);

  const selectable = useMemo(
    () =>
      rows.filter((r) => r.kind !== "heading") as Exclude<
        Row,
        { kind: "heading" }
      >[],
    [rows],
  );
  const activeRow = selectable[Math.min(active, selectable.length - 1)];

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setQuery("");
    if (refocus) trigger.current?.focus();
  }, []);

  const show = useCallback(() => {
    const i = options.findIndex((o) => o.value === value);
    setQuery("");
    setActive(Math.max(0, i));
    setOpen(true);
  }, [options, value]);

  useImperativeHandle(
    ref,
    () => ({ open: show, focus: () => trigger.current?.focus() }),
    [show],
  );

  // Position under the trigger, flipping above when there is more room there.
  const place = useCallback(() => {
    const t = trigger.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const below = vh - r.bottom - margin - 4;
    const above = r.top - margin - 4;
    const h = popover.current?.scrollHeight ?? 0;
    const flip = below < Math.min(h || 280, 280) && above > below;
    const minWidth = Math.max(r.width, 200);
    const left = Math.max(
      margin,
      Math.min(r.left, vw - Math.min(minWidth, vw - 2 * margin) - margin),
    );
    setPos(
      flip
        ? {
            left,
            bottom: vh - r.top + 4,
            minWidth,
            maxHeight: Math.min(380, above),
          }
        : {
            left,
            top: r.bottom + 4,
            minWidth,
            maxHeight: Math.min(380, below),
          },
    );
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    place();
  }, [open, place, rows.length]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const n = e.target as Node;
      if (popover.current?.contains(n) || trigger.current?.contains(n)) return;
      close(false);
    };
    const onMove = () => place();
    document.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, close, place]);

  // Move focus into the popover once it is placed.
  useEffect(() => {
    if (open && pos)
      (search.current ?? listEl.current)?.focus({ preventScroll: true });
    // Only when it first appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pos === null]);

  // Keep the active row in view.
  useEffect(() => {
    if (!open || !activeRow) return;
    document.getElementById(activeRow.id)?.scrollIntoView({ block: "nearest" });
  }, [open, activeRow]);

  const choose = (row: Exclude<Row, { kind: "heading" }> | undefined) => {
    if (!row) return;
    close(true);
    if (row.kind === "option") {
      if (row.option.value !== value) onChange(row.option.value);
    } else row.action.onSelect();
  };

  const move = (to: number) =>
    setActive(Math.max(0, Math.min(selectable.length - 1, to)));

  const onKeyDown = (e: ReactKeyboardEvent) => {
    // Nothing typed here should reach the timer or the app shortcuts.
    e.nativeEvent.stopPropagation();
    const idx = activeRow ? selectable.indexOf(activeRow) : 0;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(idx + 1);
        return;
      case "ArrowUp":
        e.preventDefault();
        move(idx - 1);
        return;
      case "Home":
        e.preventDefault();
        move(0);
        return;
      case "End":
        e.preventDefault();
        move(selectable.length - 1);
        return;
      case "PageDown":
        e.preventDefault();
        move(idx + 8);
        return;
      case "PageUp":
        e.preventDefault();
        move(idx - 8);
        return;
      case "Enter":
        e.preventDefault();
        choose(activeRow);
        return;
      case " ":
        if (hasSearch && query) return; // a space inside a search
        e.preventDefault();
        choose(activeRow);
        return;
      case "Escape":
        e.preventDefault();
        close(true);
        return;
      case "Tab":
        close(true);
        return;
    }
    // Type-ahead on the plain list; the search box does its own filtering.
    if (
      !hasSearch &&
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey
    ) {
      const now = Date.now();
      const t = typed.current;
      t.text =
        now - t.at > 700 ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
      t.at = now;
      const from = t.text.length === 1 ? idx + 1 : idx;
      const order = [...selectable.slice(from), ...selectable.slice(0, from)];
      const hit = order.find((r) =>
        (r.kind === "option" ? r.option.label : r.action.label)
          .toLowerCase()
          .startsWith(t.text),
      );
      if (hit) setActive(selectable.indexOf(hit));
    }
  };

  const onTriggerKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      show();
    }
    if (e.key === " " || e.key === "Enter") e.nativeEvent.stopPropagation();
  };

  const listId = `${uid}-list`;
  const text = selected?.label ?? label;

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={`select-trigger ${className ?? ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${label}: ${text}`}
        title={title ?? text}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={onTriggerKeyDown}
        onKeyUp={(e) =>
          (e.key === " " || e.key === "Enter") &&
          e.nativeEvent.stopPropagation()
        }
      >
        <span className="select-value">{text}</span>
        <Icon name="chevron" size={14} />
      </button>
      {open &&
        createPortal(
          <div
            ref={popover}
            className="select-popover"
            style={{
              left: pos?.left ?? 0,
              top: pos?.top,
              bottom: pos?.bottom,
              minWidth: pos?.minWidth,
              maxHeight: pos?.maxHeight,
              visibility: pos ? "visible" : "hidden",
            }}
            onKeyDown={onKeyDown}
            onKeyUp={(e) => e.nativeEvent.stopPropagation()}
          >
            {hasSearch && (
              <input
                ref={search}
                className="select-search"
                type="text"
                placeholder="Search…"
                aria-label={`Search ${label.toLowerCase()}`}
                aria-controls={listId}
                aria-activedescendant={activeRow?.id}
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
              />
            )}
            <div
              ref={listEl}
              id={listId}
              className="select-list"
              role="listbox"
              aria-label={label}
              tabIndex={-1}
              aria-activedescendant={activeRow?.id}
            >
              {rows.map((r, i) => {
                if (r.kind === "heading") {
                  return (
                    <div
                      key={r.key}
                      className="select-heading"
                      role="presentation"
                    >
                      {r.label}
                    </div>
                  );
                }
                const isActive = r === activeRow;
                const prevIsOption = rows[i - 1]?.kind === "option";
                if (r.kind === "action") {
                  return (
                    <div key={r.key}>
                      {prevIsOption && (
                        <div className="select-separator" role="separator" />
                      )}
                      <div
                        id={r.id}
                        role="option"
                        aria-selected={false}
                        className={`select-row select-action${isActive ? " active" : ""}`}
                        onPointerMove={() => setActive(selectable.indexOf(r))}
                        onClick={() => choose(r)}
                      >
                        <span
                          className="select-check select-action-icon"
                          aria-hidden="true"
                        >
                          {r.action.icon && (
                            <Icon name={r.action.icon} size={14} />
                          )}
                        </span>
                        <span className="select-label">{r.action.label}</span>
                      </div>
                    </div>
                  );
                }
                const on = r.option.value === value;
                return (
                  <div
                    key={r.key}
                    id={r.id}
                    role="option"
                    aria-selected={on}
                    className={`select-row${isActive ? " active" : ""}${on ? " selected" : ""}`}
                    onPointerMove={() => setActive(selectable.indexOf(r))}
                    onClick={() => choose(r)}
                  >
                    <span className="select-check" aria-hidden="true">
                      {on && <Icon name="check" size={14} />}
                    </span>
                    <span className="select-label">{r.option.label}</span>
                    {r.option.font && (
                      // Digits, since the display fonts have no letters.
                      <span className="select-sample" style={{ fontFamily: r.option.font }} aria-hidden="true">
                        12.34
                      </span>
                    )}
                    {r.option.hint && (
                      <span className="select-hint">{r.option.hint}</span>
                    )}
                  </div>
                );
              })}
              {selectable.length === 0 && (
                <div className="select-empty">No matches</div>
              )}
            </div>
          </div>,
          // A modal <dialog> sits in the top layer, above anything in <body>.
          trigger.current?.closest("dialog") ?? document.body,
        )}
    </>
  );
});
