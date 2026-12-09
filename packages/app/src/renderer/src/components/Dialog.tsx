import { useEffect, useRef, type ReactNode } from 'react';
import { create } from 'zustand';
import { UiIcon } from './UiIcon.js';

/**
 * In-app dialogs.
 *
 * `window.prompt` does not exist in Electron — it returns null at once — which
 * left Rename, Move and Save as a shape silently doing nothing. These replace
 * it, and `window.confirm` with it so every question looks the same. Built on
 * the native `<dialog>` element: focus trapping, Esc and the backdrop come
 * from the browser rather than from code here.
 */

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  wide = false,
}: {
  open: boolean;
  title: string;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}): JSX.Element {
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // showModal() focuses the first focusable thing, which is the header's
      // Close button: Enter would then cancel. Start in the first field
      // instead, or on the first footer button (Cancel, for a question).
      const field = dialog.querySelector<HTMLInputElement>(
        '.modal-content input[type="text"], .modal-content textarea',
      );
      if (field) {
        field.focus();
        field.select();
      } else {
        dialog.querySelector<HTMLElement>('.modal-footer button')?.focus();
      }
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={wide ? 'modal modal-wide' : 'modal'}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {open && (
        <div className="modal-body">
          <header className="modal-header">
            <h2>{title}</h2>
            <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
              <UiIcon name="close" />
            </button>
          </header>
          <div className="modal-content">{children}</div>
          {footer && <footer className="modal-footer">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

type Request =
  | {
      kind: 'text';
      title: string;
      message?: string;
      label: string;
      confirm: string;
      resolve(value: string | null): void;
    }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirm: string;
      danger: boolean;
      resolve(value: boolean): void;
    };

// The answer being typed lives beside the question, so the field already
// holds the starting text when the dialog opens and focuses it.
const useDialogStore = create<{ request: Request | null; text: string }>(() => ({
  request: null,
  text: '',
}));

/** Asks for one line of text. Resolves to null when cancelled. */
export function askText(options: {
  title: string;
  message?: string;
  label?: string;
  initial?: string;
  confirm?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    useDialogStore.setState({
      text: options.initial ?? '',
      request: {
        kind: 'text',
        title: options.title,
        message: options.message,
        label: options.label ?? 'Name',
        confirm: options.confirm ?? 'OK',
        resolve,
      },
    });
  });
}

/** Asks a yes-or-no question. Resolves to false when cancelled. */
export function confirmAction(options: {
  title: string;
  message: string;
  confirm: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    useDialogStore.setState({
      request: { kind: 'confirm', danger: false, ...options, resolve },
    });
  });
}

/** Mounted once, in App. */
export function DialogHost(): JSX.Element {
  const request = useDialogStore((state) => state.request);
  const text = useDialogStore((state) => state.text);
  const setText = (value: string): void => useDialogStore.setState({ text: value });

  const finish = (answer: string | boolean | null): void => {
    if (!request) return;
    useDialogStore.setState({ request: null });
    if (request.kind === 'text') request.resolve(typeof answer === 'string' ? answer : null);
    else request.resolve(answer === true);
  };

  const cancel = (): void => finish(request?.kind === 'text' ? null : false);
  const accept = (): void => finish(request?.kind === 'text' ? text : true);

  return (
    <Modal
      open={request !== null}
      title={request?.title ?? ''}
      onClose={cancel}
      footer={
        <>
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button
            type="button"
            className={request?.kind === 'confirm' && request.danger ? 'danger-button' : 'primary'}
            onClick={accept}
          >
            {request?.confirm ?? 'OK'}
          </button>
        </>
      }
    >
      {request?.message && <p className="modal-message">{request.message}</p>}
      {request?.kind === 'text' && (
        <label className="field">
          <span className="field-label">{request.label}</span>
          <input
            type="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') accept();
            }}
          />
        </label>
      )}
    </Modal>
  );
}
