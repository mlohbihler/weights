import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

/** How long a height change animates. */
export const RESIZE_MS = 220;

/**
 * Animates its height whenever its content's height changes: an exercise closing or
 * opening, a set collapsing to its line or reopening, drops added or removed, details
 * shown. A ResizeObserver on the content reports the new height after layout but before
 * paint, so the box starts at the old height and eases to the new one with no flash.
 * Skipped when the user prefers reduced motion, or where ResizeObserver or the Web
 * Animations API are missing (as in tests).
 */
export function AutoHeight({ children }: { children: ComponentChildren }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content || typeof ResizeObserver === 'undefined' || !box.animate) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let last: number | undefined;
    let running: Animation | undefined;

    const observer = new ResizeObserver(() => {
      const next = content.offsetHeight;
      const prev = last;
      last = next;
      if (prev === undefined || Math.abs(next - prev) < 1 || reduced.matches) return;
      // Mid-animation, start from where the box is now rather than jumping.
      const from = running ? box.getBoundingClientRect().height : prev;
      running?.cancel();
      const animation = box.animate([{ height: `${from}px` }, { height: `${next}px` }], {
        duration: RESIZE_MS,
        easing: 'cubic-bezier(0.2, 0, 0, 1)',
      });
      running = animation;
      // Clip while the height moves; a newer animation takes over the clipping itself.
      box.style.overflow = 'hidden';
      const done = () => {
        if (running !== animation) return;
        running = undefined;
        box.style.overflow = '';
      };
      animation.onfinish = done;
      animation.oncancel = done;
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      running?.cancel();
    };
  }, []);

  return (
    <div ref={outer}>
      {/* display: flow-root keeps children's margins inside, so they're measured. */}
      <div ref={inner} style={{ display: 'flow-root' }}>
        {children}
      </div>
    </div>
  );
}
