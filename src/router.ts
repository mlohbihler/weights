import { signal } from '@preact/signals';

export type Route =
  | { name: 'history' }
  | { name: 'newWorkout' }
  | { name: 'workout'; id: string }
  | { name: 'settings' }
  | { name: 'notFound' };

/**
 * Hash routes: '#/', '#/workout/new', '#/workout/<id>', '#/settings'. Hash routing needs
 * no server fallback.
 */
export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#/, '') || '/';
  if (path === '/') return { name: 'history' };
  if (path === '/settings') return { name: 'settings' };
  if (path === '/workout/new') return { name: 'newWorkout' };
  const m = /^\/workout\/([\w-]+)$/.exec(path);
  if (m?.[1]) return { name: 'workout', id: m[1] };
  return { name: 'notFound' };
}

/** Where the page last shown is kept, so the home-screen app can reopen it. */
export const LAST_ROUTE_KEY = 'weights:lastRoute';

/**
 * The hash to start on. A fresh launch of the installed app ignores the address it was
 * given (a home-screen icon can hold the address of the page it was added from, such as a
 * workout since deleted) and reopens the last page shown, or the list. In a browser tab,
 * or on a reload (such as Update), the address is kept.
 */
export function launchHash(
  current: string,
  { standalone, reload, saved }: { standalone: boolean; reload: boolean; saved: string | null },
): string {
  if (!standalone || reload) return current;
  return saved && parseRoute(saved).name !== 'notFound' ? saved : '';
}

function remember(hash: string): void {
  try {
    localStorage.setItem(LAST_ROUTE_KEY, hash);
  } catch {
    // Storage blocked or full: the app just opens on the list next time.
  }
}

function startHash(): string {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LAST_ROUTE_KEY);
  } catch {
    // ignore, as in remember()
  }
  const nav = performance.getEntriesByType?.('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  const hash = launchHash(location.hash, {
    standalone:
      matchMedia?.('(display-mode: standalone)').matches === true ||
      (navigator as { standalone?: boolean }).standalone === true,
    reload: nav?.type === 'reload',
    saved,
  });
  if (hash !== location.hash)
    history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
  return hash;
}

const inBrowser = typeof window !== 'undefined';

let movedInApp = false;
/**
 * Whether the app has changed page since it loaded. A workout missing from the page the
 * app opened on is a stale address (a home-screen icon or old link), so the list is shown
 * instead of "Workout not found".
 */
export function hasNavigated(): boolean {
  return movedInApp;
}

export const route = signal<Route>(parseRoute(inBrowser ? startHash() : ''));

if (inBrowser) {
  remember(location.hash);
  window.addEventListener('hashchange', () => {
    movedInApp = true;
    route.value = parseRoute(location.hash);
    remember(location.hash);
  });
}

export function navigate(path: string, { replace = false } = {}): void {
  const hash = `#${path}`;
  if (replace) {
    history.replaceState(null, '', hash);
    movedInApp = true;
    route.value = parseRoute(hash);
    remember(hash);
  } else {
    location.hash = hash;
  }
}
