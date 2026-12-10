import { useCallback, useEffect, useRef, useState } from 'react';

export interface Toast {
  id: number;
  message: string;
  /** Shown as a button, e.g. Undo. */
  action?: { label: string; run: () => void };
  tone?: 'info' | 'celebrate';
}

const DURATION_MS = 5000;

/**
 * A small queue of transient messages with an optional action. Every toast
 * whose action is Undo also goes on an undo stack, so Ctrl+Z (and the palette's
 * Undo) can reverse it after the toast has gone, as in any KDE app.
 */
export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const stack = useRef<Array<{ id: number; message: string; run: () => void }>>([]);
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  const sync = () => setUndoLabel(stack.current.at(-1)?.message ?? null);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = nextId.current++;
    let shown = toast;
    if (toast.action?.label === 'Undo') {
      const run = toast.action.run;
      stack.current = [...stack.current.slice(-(UNDO_DEPTH - 1)), { id, message: toast.message, run }];
      // Undoing from the toast takes it off the stack too.
      shown = { ...toast, action: { label: 'Undo', run: () => ((stack.current = stack.current.filter((u) => u.id !== id)), sync(), run()) } };
      sync();
    }
    setToasts((t) => [...t.slice(-2), { ...shown, id }]);
  }, []);
  /** Reverses the latest undoable action; false when there is none. */
  const undo = useCallback((): boolean => {
    const last = stack.current.at(-1);
    if (!last) return false;
    stack.current = stack.current.slice(0, -1);
    sync();
    setToasts((t) => t.filter((x) => x.id !== last.id));
    last.run();
    const id = nextId.current++;
    setToasts((t) => [...t.slice(-2), { id, message: `Undone: ${last.message}` }]);
    return true;
  }, []);
  return { toasts, show, dismiss, undo, undoLabel };
}

/** How many actions Ctrl+Z can reverse. */
const UNDO_DEPTH = 20;

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <ToastItem key={t.id} toast={t} dismiss={dismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, dismiss }: { toast: Toast; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => dismiss(toast.id), DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast.id, dismiss]);
  return (
    <div className={`toast toast-${toast.tone ?? 'info'}`}>
      <span>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.run();
            dismiss(toast.id);
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
