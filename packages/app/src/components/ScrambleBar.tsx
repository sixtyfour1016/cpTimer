import { useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Modal.js';
import { scrambleTypesFor } from '../scramble/index.js';
import type { EventId } from '@cube/timer';
import { scrambleLines, validateScrambles } from './scramble-validation.js';
import './ScrambleBar.css';

interface Props {
  scramble: string | null;
  canGoBack: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onCustom: (scrambles: string[]) => void;
  long: boolean;
  /** cubing.js puzzle id of the current event; scrambles are only checked for puzzles with a parser. */
  puzzle?: string;
  event?: EventId;
  /** The active scramble type id; a practice type shows a badge that goes back to WCA. */
  scrambleType?: string;
  onScrambleType?: (id: string) => void;
}

/** The current scramble with previous / next, copy on click, and pasting your own. */
export function ScrambleBar({ scramble, canGoBack, onPrevious, onNext, onCustom, long, puzzle = '', event, scrambleType = 'wca', onScrambleType }: Props) {
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const text = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const types = event ? scrambleTypesFor(event) : [];
  const current = types.find((t) => t.id === scrambleType) ?? types[0];
  const practice = !!current && current.id !== 'wca';

  // csTimer's auto size: when the scramble does not fit its panel, the text shrinks (to half at most)
  // rather than scrolling. A panel that grows with its content (phones) never needs it.
  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    const fit = () => {
      let f = 1;
      el.style.setProperty('--scramble-fit', '1');
      while (f > 0.5 && el.scrollHeight > el.clientHeight + 1) {
        f = Math.round((f - 0.05) * 100) / 100;
        el.style.setProperty('--scramble-fit', String(f));
      }
    };
    // The buttons' width is kept free on the left too, so the text centres on the panel.
    const side = () => {
      const w = actions.current?.offsetWidth ?? 0;
      el.parentElement?.style.setProperty('--scramble-side', `${w}px`);
    };
    side();
    fit();
    const ro = new ResizeObserver(() => {
      side();
      fit();
    });
    ro.observe(el);
    if (actions.current) ro.observe(actions.current);
    return () => ro.disconnect();
  }, [scramble, long, editing]);

  // Size the editor to its content (no scrollbar, no jump): measure with height auto, then pin.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  }, [draft, editing]);

  const copy = async () => {
    if (!scramble) return;
    let result: 'ok' | 'failed' = 'ok';
    try {
      await navigator.clipboard.writeText(scramble);
    } catch {
      result = 'failed';
    }
    setCopied(result);
    setTimeout(() => setCopied(null), 1400);
  };

  if (editing) {
    return (
      <form
        className="scramble-bar scramble-edit"
        onSubmit={(e) => {
          e.preventDefault();
          const issue = validateScrambles(draft, puzzle);
          if (issue) {
            setError(issue.message);
            return;
          }
          const lines = scrambleLines(draft);
          if (lines.length) onCustom(lines);
          setEditing(false);
          setDraft('');
          setError(null);
        }}
      >
        <textarea
          ref={area}
          autoFocus
          value={draft}
          rows={2}
          placeholder="Paste one scramble per line"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'scramble-edit-error' : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        />
        {error && (
          <p id="scramble-edit-error" className="scramble-edit-error" role="alert">
            {error}
          </p>
        )}
        <div className="scramble-edit-actions">
          <button type="button" className="ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="submit" className="primary">
            Use scrambles
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="scramble-bar">
      <button
        ref={text}
        type="button"
        className={`scramble-text ${long ? 'long' : ''}`}
        title="Click to copy"
        onClick={copy}
        disabled={!scramble}
      >
        {scramble ?? <span className="shimmer">Generating scramble…</span>}
      </button>
      <div ref={actions} className="scramble-actions">
        {/* Beside the buttons, outside the text (which may scroll), so it is never cut off. */}
        <span className="copied" role="status">
          {copied === 'ok' ? 'Copied' : copied === 'failed' ? 'Could not copy' : ''}
        </span>
        {/* The type picker is in the top bar (csTimer's order); a practice type is flagged here, by the scramble. */}
        {practice && onScrambleType && (
          <button
            type="button"
            className="scramble-type-badge"
            title="Practice scrambles count in your session stats but never set a personal best. Click to go back to WCA."
            onClick={() => onScrambleType('wca')}
          >
            Practice · {current.label} <Icon name="close" size={12} />
          </button>
        )}
        <button type="button" className="icon-button" aria-label="Previous scramble" disabled={!canGoBack} onClick={onPrevious}>
          <Icon name="left" />
        </button>
        <button type="button" className="icon-button" aria-label="Next scramble" onClick={onNext}>
          <Icon name="right" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Enter your own scramble"
          onClick={() => setEditing(true)}
        >
          <Icon name="edit" />
        </button>
      </div>
    </div>
  );
}
