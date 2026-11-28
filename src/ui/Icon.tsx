export type IconName = 'back' | 'close' | 'info' | 'more' | 'plus' | 'settings';

/** Stroke drawings on a 24×24 grid. Dots are filled so they stay round at any size. */
function shapes(name: IconName) {
  switch (name) {
    case 'back':
      return <path d="M15 5l-7 7 7 7" />;
    case 'close':
      return <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />;
    case 'info':
      return (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5.5" />
          <circle cx="12" cy="7.75" r="1.25" fill="currentColor" stroke="none" />
        </>
      );
    case 'more':
      return (
        <>
          <circle cx="5" cy="12" r="1.75" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.75" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.75" fill="currentColor" stroke="none" />
        </>
      );
    case 'plus':
      return <path d="M12 5v14M5 12h14" />;
    case 'settings':
      // A gear with eight teeth (generated: root radius 7.4, tip radius 10).
      return (
        <>
          <path d="M10.21 4.82L10.61 2.1L13.39 2.1L13.79 4.82A7.4 7.4 0 0 1 15.81 5.66L18.02 4.01L19.99 5.98L18.34 8.19A7.4 7.4 0 0 1 19.18 10.21L21.9 10.61L21.9 13.39L19.18 13.79A7.4 7.4 0 0 1 18.34 15.81L19.99 18.02L18.02 19.99L15.81 18.34A7.4 7.4 0 0 1 13.79 19.18L13.39 21.9L10.61 21.9L10.21 19.18A7.4 7.4 0 0 1 8.19 18.34L5.98 19.99L4.01 18.02L5.66 15.81A7.4 7.4 0 0 1 4.82 13.79L2.1 13.39L2.1 10.61L4.82 10.21A7.4 7.4 0 0 1 5.66 8.19L4.01 5.98L5.98 4.01L8.19 5.66A7.4 7.4 0 0 1 10.21 4.82Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      );
  }
}

/**
 * A small line icon in the current text colour. Decorative: the button or link around
 * it carries the accessible name.
 */
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      class="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {shapes(name)}
    </svg>
  );
}
