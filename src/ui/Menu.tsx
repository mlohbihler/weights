import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

interface Props {
  /** Accessible name, e.g. "Set 2 options". */
  label: string;
  class?: string;
  /**
   * Asks the owner to close the menu. `returnFocus` is true when the menu was dismissed
   * from the keyboard (Escape), so focus should go back to the button that opened it.
   */
  onClose: (returnFocus: boolean) => void;
  /**
   * The button that toggles the menu, if any. Presses on it are left to it, so pressing
   * it again closes the menu rather than closing and reopening it.
   */
  anchor?: RefObject<HTMLElement | null>;
  /** The items: buttons with role="menuitem". */
  children: ComponentChildren;
}

function itemsOf(menu: HTMLElement | null): HTMLElement[] {
  return [...(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
}

/**
 * A popup menu following the ARIA menu pattern. Focus moves to the first item when it
 * opens; Up / Down (wrapping), Home and End move between items; Escape, a press outside
 * or focus moving elsewhere closes it. Render it only while open.
 */
export function Menu({ label, class: className, onClose, anchor, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  /** Whether a node is outside both the menu and its toggle button. */
  const isOutside = (node: Node) =>
    !ref.current?.contains(node) && !anchor?.current?.contains(node);
  // The owner passes a new onClose on every render; read the latest through a ref so the
  // effect below runs once (re-running it would move focus back to the first item).
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    itemsOf(ref.current)[0]?.focus();
    const outside = (e: PointerEvent) => {
      if (isOutside(e.target as Node)) close.current(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close.current(true);
    };
    // Defer so the press that opened the menu doesn't immediately close it.
    // (isOutside reads refs, so this one-time setup stays correct.)
    const t = setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    document.addEventListener('keydown', escape);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);

  function onKeyDown(e: KeyboardEvent) {
    const items = itemsOf(ref.current);
    const i = items.indexOf(document.activeElement as HTMLElement);
    const last = items.length - 1;
    const next =
      e.key === 'ArrowDown'
        ? items[i >= last ? 0 : i + 1]
        : e.key === 'ArrowUp'
          ? items[i <= 0 ? last : i - 1]
          : e.key === 'Home'
            ? items[0]
            : e.key === 'End'
              ? items[last]
              : undefined;
    if (next) {
      e.preventDefault();
      next.focus();
    }
  }

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      class={`popup-menu ${className ?? ''}`}
      onKeyDown={onKeyDown}
      onFocusOut={(e) => {
        // Tabbing away closes it; focus simply disappearing (an item removed) doesn't.
        const to = e.relatedTarget as Node | null;
        if (to && isOutside(to)) close.current(false);
      }}
    >
      {children}
    </div>
  );
}
