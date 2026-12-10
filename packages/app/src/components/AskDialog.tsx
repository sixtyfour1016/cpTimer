import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { Modal } from './Modal.js';

/** What to ask: a text field (with a default) or a yes/no question. */
export type AskRequest =
  | { kind: 'text'; title: string; label: string; initial: string; confirmLabel: string; hint?: string }
  | { kind: 'confirm'; title: string; message: string; confirmLabel: string; danger?: boolean };

export interface Ask {
  /** Resolves with the trimmed text, or null when cancelled or left empty. */
  text: (req: Omit<Extract<AskRequest, { kind: 'text' }>, 'kind'>) => Promise<string | null>;
  confirm: (req: Omit<Extract<AskRequest, { kind: 'confirm' }>, 'kind'>) => Promise<boolean>;
}

/** Name for a new session: the next free "<short> session N". */
export function defaultSessionName(short: string, names: readonly string[]): string {
  let n = names.length + 1;
  while (names.includes(`${short} session ${n}`)) n++;
  return `${short} session ${n}`;
}

const AskContext = createContext<Ask | null>(null);
export const AskProvider = AskContext.Provider;
export function useAsk(): Ask {
  const ask = useContext(AskContext);
  if (!ask) throw new Error('useAsk needs an AskProvider');
  return ask;
}

/**
 * Replacement for window.prompt / window.confirm (which some browsers and
 * embedded views refuse): `ask` is promise based, `node` must be rendered once.
 */
export function useAskDialog(): { ask: Ask; node: ReactNode } {
  const [req, setReq] = useState<AskRequest | null>(null);
  const resolver = useRef<((v: string | boolean | null) => void) | null>(null);
  const [value, setValue] = useState('');

  const open = useCallback((r: AskRequest) => {
    resolver.current?.(null);
    setValue(r.kind === 'text' ? r.initial : '');
    setReq(r);
    return new Promise<string | boolean | null>((res) => {
      resolver.current = res;
    });
  }, []);
  // The dialog opens after React mounts its content, so autoFocus alone misses it.
  const focusFirst = useCallback((el: HTMLElement | null) => {
    if (el) setTimeout(() => el.focus(), 0);
  }, []);
  const finish = useCallback((v: string | boolean | null) => {
    resolver.current?.(v);
    resolver.current = null;
    setReq(null);
  }, []);

  const ask: Ask = {
    text: (r) =>
      open({ kind: 'text', ...r }).then((v) => (typeof v === 'string' && v.trim() ? v.trim() : null)),
    confirm: (r) => open({ kind: 'confirm', ...r }).then((v) => v === true),
  };
  // Stable identity is not needed: callers read it at call time.
  const stable = useRef(ask);
  stable.current = ask;
  const proxy = useRef<Ask>({
    text: (r) => stable.current.text(r),
    confirm: (r) => stable.current.confirm(r),
  }).current;

  const node = (
    <Modal open={req !== null} onClose={() => finish(req?.kind === 'confirm' ? false : null)} title={req?.title ?? ''} className="ask-dialog">
      {req && (
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            finish(req.kind === 'text' ? value : true);
          }}
        >
          {req.kind === 'text' ? (
            <label className="ask-field">
              <span className="ask-label">{req.label}</span>
              <input
                ref={focusFirst}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                maxLength={60}
              />
              {req.hint && <span className="ask-hint">{req.hint}</span>}
            </label>
          ) : (
            <p className="ask-message">{req.message}</p>
          )}
          <div className="ask-actions">
            <button type="button" onClick={() => finish(req.kind === 'confirm' ? false : null)}>
              Cancel
            </button>
            <button
              type="submit"
              className={`primary${req.kind === 'confirm' && req.danger ? ' danger' : ''}`}
              ref={req.kind === 'confirm' ? focusFirst : undefined}
              disabled={req.kind === 'text' && !value.trim()}
            >
              {req.confirmLabel}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
  return { ask: proxy, node };
}
