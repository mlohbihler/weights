import { signal } from '@preact/signals';
import { registerSW } from 'virtual:pwa-register';
import { flushAllEditors } from './state/editor';

/** A new version has been downloaded and is waiting; the banner offers to switch. */
export const updateReady = signal(false);

/** Check for a new version at most this often while the app stays open. */
const CHECK_INTERVAL_MS = 60 * 60 * 1000;

let applyUpdateFn: ((reload?: boolean) => Promise<void>) | undefined;

/**
 * Registers the service worker, which precaches the whole app so it works offline.
 * The only network traffic is the browser checking sw.mjs for a new version: on start,
 * when the app comes back to the foreground, and hourly.
 */
export function startPwa(): void {
  if (!('serviceWorker' in navigator)) return;
  applyUpdateFn = registerSW({
    onNeedRefresh() {
      updateReady.value = true;
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        if (document.visibilityState === 'visible' && navigator.onLine) {
          void registration.update();
        }
      };
      document.addEventListener('visibilitychange', check);
      setInterval(check, CHECK_INTERVAL_MS);
    },
  });
}

/** Saves any pending edits, then switches to the new version (reloads the page). */
export async function applyUpdate(): Promise<void> {
  await flushAllEditors();
  await applyUpdateFn?.(true);
}
