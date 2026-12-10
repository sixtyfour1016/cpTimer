import { useMemo, useState } from "react";
import { shortcutLabel, type Command } from "../commands.js";
import { Modal } from "./Modal.js";
import "./CommandPalette.css";

interface Props {
  open: boolean;
  onClose: () => void;
  commands: readonly Command[];
}

/** Ctrl/Cmd+K: every action, searchable. Arrow keys move, Enter runs. */
export function CommandPalette({ open, onClose, commands }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands
      .filter((c) => c.enabled !== false && !c.hidden)
      .filter((c) =>
        words.every((w) => `${c.section} ${c.title}`.toLowerCase().includes(w)),
      );
  }, [commands, query]);

  const close = () => {
    setQuery("");
    setActive(0);
    onClose();
  };
  const run = (c: Command | undefined) => {
    if (!c) return;
    close();
    c.run();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Command palette"
      hideTitle
      className="palette"
    >
      <input
        autoFocus
        className="palette-input"
        placeholder="Type a command…"
        value={query}
        aria-label="Search commands"
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown")
            setActive((i) => Math.min(i + 1, results.length - 1));
          else if (e.key === "ArrowUp") setActive((i) => Math.max(i - 1, 0));
          else if (e.key === "Enter") run(results[active]);
          else return;
          e.preventDefault();
        }}
      />
      <ul className="palette-list" role="listbox" aria-label="Commands">
        {results.map((c, i) => (
          <li
            key={c.id}
            role="option"
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => run(c)}
          >
            <span className="palette-section">{c.section}</span>
            <span className="palette-title">{c.title}</span>
            {c.shortcut && <kbd>{shortcutLabel(c.shortcut)}</kbd>}
          </li>
        ))}
        {results.length === 0 && (
          <li className="muted palette-empty">No matching command</li>
        )}
      </ul>
    </Modal>
  );
}
