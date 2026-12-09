import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * A button that drops down a short list of actions.
 *
 * Closes on a pick, on Esc and on any click outside it. Used for the File
 * menu and the ⋯ menus on layers and saved shapes, which keep rarely-used
 * actions out of the way without hiding them.
 */

export interface MenuItem {
  label: string;
  onSelect(): void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
}

export function MenuButton({
  label,
  children,
  items,
  className = 'icon-button',
  align = 'start',
}: {
  /** The accessible name, and the tooltip. */
  label: string;
  /** What the button shows. */
  children: ReactNode;
  items: (MenuItem | 'separator')[];
  className?: string;
  align?: 'start' | 'end';
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Fixed to the window rather than to the button, so a scrolling drawer's
  // edge cannot clip it; kept on screen, and above the button near the bottom.
  useLayoutEffect(() => {
    const button = ref.current?.querySelector('button');
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const anchor = button.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const margin = 8;
    const left = align === 'end' ? anchor.right - box.width : anchor.left;
    let top = anchor.bottom + 4;
    if (top + box.height > window.innerHeight - margin) top = anchor.top - box.height - 4;
    menu.style.left = `${Math.max(margin, Math.min(left, window.innerWidth - box.width - margin))}px`;
    menu.style.top = `${Math.max(margin, top)}px`;
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent): void => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="menu-anchor" ref={ref}>
      <button
        type="button"
        className={className}
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        {children}
      </button>
      {open && (
        <div className="menu" role="menu" ref={menuRef}>
          {items.map((item, index) =>
            item === 'separator' ? (
              <div key={`separator-${index}`} className="menu-separator" role="separator" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={item.danger ? 'menu-item menu-item-danger' : 'menu-item'}
                disabled={item.disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  setOpen(false);
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
                {item.hint && <kbd>{item.hint}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
