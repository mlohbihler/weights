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

const inBrowser = typeof window !== 'undefined';

export const route = signal<Route>(parseRoute(inBrowser ? location.hash : ''));

if (inBrowser) {
  window.addEventListener('hashchange', () => {
    route.value = parseRoute(location.hash);
  });
}

export function navigate(path: string, { replace = false } = {}): void {
  const hash = `#${path}`;
  if (replace) {
    history.replaceState(null, '', hash);
    route.value = parseRoute(hash);
  } else {
    location.hash = hash;
  }
}
