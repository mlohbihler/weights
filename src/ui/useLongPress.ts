import { useEffect, useRef } from 'preact/hooks';

/** How long a press must be held, and how far the finger may drift (e.g. scrolling). */
export const HOLD_MS = 500;
const MOVE_TOLERANCE_PX = 10;
/**
 * After a long press fires, a contextmenu or pointer click arriving within this time is
 * the same gesture finishing (Android's contextmenu, the release's click), not a new one.
 */
const SAME_GESTURE_MS = 1000;

/** Presses that start on these are left alone (typing, steppers, other buttons). */
const IGNORE = 'input, select, textarea, button:not([data-long-press]), a, .stepper';

/**
 * Pointer handlers that call `onLongPress` after a press held for HOLD_MS without moving.
 * A right-click (desktop) or the system long-press gesture (Android's contextmenu) also
 * triggers it, once per press. The click that follows a long press is swallowed, so the
 * element underneath doesn't also react as if tapped. Spread the result onto the element.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  /** When the last long press fired (0 = none since the last pointerdown). */
  const firedAt = useRef(0);
  const justFired = () => Date.now() - firedAt.current < SAME_GESTURE_MS;
  const cancel = () => {
    clearTimeout(timer.current);
    start.current = null;
  };
  useEffect(() => cancel, []);

  const fire = () => {
    cancel();
    firedAt.current = Date.now();
    navigator.vibrate?.(10);
    onLongPress();
  };

  return {
    onPointerDown(e: PointerEvent) {
      firedAt.current = 0;
      if (e.button !== 0 || (e.target as Element).closest(IGNORE)) return;
      start.current = { x: e.clientX, y: e.clientY };
      clearTimeout(timer.current);
      timer.current = setTimeout(fire, HOLD_MS);
    },
    onPointerMove(e: PointerEvent) {
      const s = start.current;
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu(e: MouseEvent) {
      if ((e.target as Element).closest(IGNORE)) return;
      e.preventDefault();
      // Android sends contextmenu after a long press our timer has already handled.
      if (!justFired()) fire();
    },
    onClickCapture(e: MouseEvent) {
      // Pointer clicks only (detail > 0): keyboard activation is never a long press.
      if (justFired() && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      }
      firedAt.current = 0;
    },
  };
}
