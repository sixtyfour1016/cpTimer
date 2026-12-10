import type { RefObject } from "react";
import type { EventId } from "@cube/timer";
import type { SessionRow } from "../data/db.js";
import { EVENTS } from "../events.js";
import { shortcutLabel } from "../commands.js";
import type { CubeRow } from "../gear/types.js";
import { Icon, type IconName } from "./Modal.js";
import { Select } from "./Select.js";
import "./TopBar.css";
import type { SelectHandle, SelectOption } from "./Select.js";

const NONE = "__none";

const EVENT_GROUPS: Record<string, string> = {
  "333": "Cubes",
  "222": "Cubes",
  "444": "Cubes",
  "555": "Cubes",
  "666": "Big cubes",
  "777": "Big cubes",
  clock: "Other puzzles",
  minx: "Other puzzles",
  pyram: "Other puzzles",
  skewb: "Other puzzles",
  sq1: "Other puzzles",
};

/** Common events first, grouped; the rest under one heading. */
const EVENT_OPTIONS: readonly SelectOption[] = EVENTS.map((e) => ({
  value: e.id,
  label: e.name,
  group: EVENT_GROUPS[e.id] ?? "One-handed, blind, FMC",
})).sort((a, b) => groupRank(a.group) - groupRank(b.group));

function groupRank(g: string): number {
  return [
    "Cubes",
    "Big cubes",
    "Other puzzles",
    "One-handed, blind, FMC",
  ].indexOf(g);
}

export type View = "timer" | "trainer" | "insights" | "store";

/** The scramble type picker: shown on the timer screen only, first in the row as in csTimer. */
export interface ScrambleTypePicker {
  value: string;
  options: readonly SelectOption[];
  onChange: (id: string) => void;
  title: string;
}

interface Props {
  view: View;
  onView: (v: View) => void;
  event: EventId;
  sessions: readonly SessionRow[];
  current: SessionRow;
  onEvent: (event: EventId) => void;
  onSession: (id: string) => void;
  onNewSession: () => void;
  /** Cubes for the current event, archived ones left out. */
  cubes: readonly CubeRow[];
  activeCubeId: string | null;
  onCube: (id: string | null) => void;
  onManageCubes: () => void;
  cubePickerRef: RefObject<SelectHandle | null>;
  scrambleType?: ScrambleTypePicker;
  /** Show the puzzle, session and cube pickers; off on pages they do nothing for (Insights picks its own event). */
  pickers?: boolean;
  onPalette: () => void;
  onSettings: () => void;
  /** Settings › Appearance (themes, with a link to the theme store). */
  onAppearance: () => void;
  /** The home page's address, for the logo link. */
  homeHref: string;
  /** Whether the layout editor is open; undefined where there is no layout to edit (other views, phones). */
  layoutEditing?: boolean;
  onEditLayout: () => void;
}

/**
 * The bar across the top, laid out like csTimer: in the top-left corner, as
 * wide as the sidebar below it, csTimer's block of square buttons with the logo
 * across the middle (a single row of icons on phones or without a sidebar):
 * the app's settings above the logo, the other pages below it, and the logo
 * itself back home. Then, centred over the scramble, what you are timing, in
 * csTimer's order: scramble type, puzzle, session, cube.
 */
export function TopBar({
  view,
  onView,
  event,
  sessions,
  current,
  onEvent,
  onSession,
  onNewSession,
  cubes,
  activeCubeId,
  onCube,
  onManageCubes,
  cubePickerRef,
  scrambleType,
  pickers = true,
  onPalette,
  onSettings,
  onAppearance,
  homeHref,
  layoutEditing,
  onEditLayout,
}: Props) {
  const forEvent = sessions.filter((s) => s.event === event);
  return (
    <header className="topbar">
      <div className="topbar-rail">
        <RailButton icon="settings" label="Settings" shortcut="Mod+," onClick={onSettings} />
        <RailButton icon="palette" label="Appearance" onClick={onAppearance} />
        {layoutEditing !== undefined && (
          <RailButton icon="layout" label="Edit layout" pressed={layoutEditing} onClick={onEditLayout} />
        )}
        {/* The logo goes home, as on any site; a real link, so it also opens in a new tab. */}
        <a
          className="brand"
          href={homeHref}
          title="cpTimer: back to the timer"
          aria-current={view === "timer" ? "page" : undefined}
          onClick={(e) => {
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            onView("timer");
          }}
        >
          <img className="brand-mark" src="/icon.svg" alt="" />
          <span className="brand-name">cpTimer</span>
        </a>
        <RailButton
          icon="target"
          label="Trainer"
          pressed={view === "trainer"}
          onClick={() => onView(view === "trainer" ? "timer" : "trainer")}
        />
        <RailButton
          icon="chart"
          label="Insights"
          pressed={view === "insights"}
          onClick={() => onView(view === "insights" ? "timer" : "insights")}
        />
        <RailButton icon="search" label="Commands" shortcut="Mod+K" onClick={onPalette} />
      </div>

      <div className="topbar-controls" hidden={!pickers}>
        {scrambleType && (
          <Select
            className="select-scramble-type"
            label="Scramble type"
            title={scrambleType.title}
            value={scrambleType.value}
            options={scrambleType.options}
            onChange={scrambleType.onChange}
          />
        )}
        <Select
          className="select-event"
          label="Puzzle"
          title={`Puzzle: ${EVENT_OPTIONS.find((o) => o.value === event)?.label ?? event}`}
          value={event}
          options={EVENT_OPTIONS}
          onChange={onEvent}
        />
        <div className="session-group">
          <Select
            className="select-session"
            label="Session"
            value={current.id}
            options={forEvent.map((s) => ({ value: s.id, label: s.name }))}
            title={`Session: ${current.name}`}
            onChange={onSession}
          />
          <button
            type="button"
            className="icon-button session-add"
            aria-label="New session"
            title="New session"
            onClick={onNewSession}
          >
            <Icon name="plus" />
          </button>
        </div>
        <Select
          ref={cubePickerRef}
          className="select-cube"
          label="Cube"
          title={`Cube: ${cubes.find((c) => c.id === activeCubeId)?.name ?? "No cube"} (${shortcutLabel("U")})`}
          value={activeCubeId ?? NONE}
          options={[
            { value: NONE, label: "No cube" },
            ...cubes.map((c) => ({ value: c.id, label: c.name })),
          ]}
          onChange={(v) => onCube(v === NONE ? null : v)}
          actions={[
            {
              id: "manage",
              label: "Manage cubes…",
              icon: "settings",
              onSelect: onManageCubes,
            },
          ]}
        />
      </div>

    </header>
  );
}

/** One square button in the corner block. */
function RailButton({
  icon,
  label,
  shortcut,
  pressed,
  onClick,
}: {
  icon: IconName;
  label: string;
  shortcut?: string;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="icon-button rail-button"
      aria-label={label}
      title={shortcut ? `${label} (${shortcutLabel(shortcut)})` : label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}
