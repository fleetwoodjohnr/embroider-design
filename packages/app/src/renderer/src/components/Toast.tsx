import { create } from 'zustand';
import { UiIcon } from './UiIcon.js';

/**
 * Short confirmations — "Saved", "Exported 42 KB" — that clear themselves.
 *
 * They replace the old status-bar message, which was cut off at 46 characters
 * and stayed until clicked. Errors stay twice as long as good news.
 */

export type ToastTone = 'info' | 'success' | 'warn';

interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

const useToastStore = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let nextId = 1;

export function toast(text: string, tone: ToastTone = 'info'): void {
  const id = nextId++;
  // Newest last, at most three: a burst of messages should not wall off the canvas.
  useToastStore.setState((state) => ({ toasts: [...state.toasts, { id, text, tone }].slice(-3) }));
  setTimeout(dismiss, tone === 'warn' ? 9000 : 4500, id);
}

function dismiss(id: number): void {
  useToastStore.setState((state) => ({ toasts: state.toasts.filter((entry) => entry.id !== id) }));
}

export function ToastHost(): JSX.Element {
  const toasts = useToastStore((state) => state.toasts);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((entry) => (
        <div key={entry.id} className={`toast toast-${entry.tone}`}>
          <UiIcon
            name={entry.tone === 'success' ? 'check-circle' : entry.tone === 'warn' ? 'warning' : 'info'}
            size={18}
          />
          <span>{entry.text}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => dismiss(entry.id)}
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
