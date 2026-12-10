import { useState } from 'react';
import { parseTime, type Penalty } from '@cube/timer';

interface Props {
  onSubmit: (timeMs: number, penalty: Penalty) => void;
}

/**
 * Typing mode, for Stackmat or phone-timer users: "1234" is 12.34, "1:02.5"
 * works too, and a trailing + or "dnf" sets the penalty.
 */
export function TypedEntry({ onSubmit }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState(false);

  return (
    <form
      className="typed-entry"
      onSubmit={(e) => {
        e.preventDefault();
        const raw = text.trim().toLowerCase();
        const dnf = /dnf/.test(raw);
        const plus = raw.endsWith('+');
        const ms = parseTime(raw.replace(/dnf|\(|\)|\+/g, ''));
        if (ms === null) return setError(true);
        onSubmit(ms, dnf ? 'DNF' : plus ? '+2' : 'OK');
        setText('');
        setError(false);
      }}
    >
      <input
        autoFocus
        inputMode="decimal"
        aria-label="Time"
        aria-invalid={error}
        placeholder="0.00"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setError(false);
        }}
      />
      <p className="timer-hint">
        {error ? 'Could not read that time' : 'Type a time and press Enter. Add + for +2, or DNF.'}
      </p>
    </form>
  );
}
