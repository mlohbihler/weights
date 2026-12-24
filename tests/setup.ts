/**
 * Shared test setup. Component tests opt into a browser-like DOM with
 * `// @vitest-environment jsdom`; this fills the gaps jsdom has and cleans up renders.
 */
import 'fake-indexeddb/auto';
import { afterAll, afterEach } from 'vitest';

if (typeof window !== 'undefined') {
  const { cleanup } = await import('@testing-library/preact');
  afterEach(() => cleanup());
  // Preact runs effects after the next frame or 35 ms, whichever is first. Closing the test
  // page stops its frames but not that timer, which then fails the run by calling the page's
  // missing cancelAnimationFrame. So let it fire before the page goes.
  afterAll(() => new Promise((resolve) => setTimeout(resolve, 50)));

  // jsdom has no <dialog> behaviour: model showModal/close and the async close event.
  const proto = window.HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
  };
  // Pending close events are cancelled after each test: one firing after the test file's
  // environment is torn down makes jsdom throw an unhandled error that fails the run.
  const pendingCloses = new Set<ReturnType<typeof setTimeout>>();
  afterEach(() => {
    for (const t of pendingCloses) clearTimeout(t);
    pendingCloses.clear();
  });
  if (!proto.showModal) {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
      this.querySelector<HTMLElement>('[autofocus]')?.focus();
    };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      const t = setTimeout(() => {
        pendingCloses.delete(t);
        const view = this.ownerDocument.defaultView;
        if (view) this.dispatchEvent(new view.Event('close'));
      }, 0);
      pendingCloses.add(t);
    };
  }

  // jsdom has no layout, so no scrolling or media queries.
  Element.prototype.scrollIntoView ??= () => {};
  window.matchMedia ??= (media: string) =>
    Object.assign(new EventTarget(), { matches: false, media }) as MediaQueryList;

  // jsdom has no IntersectionObserver; nothing in the tests depends on it firing.
  if (!('IntersectionObserver' in window)) {
    Object.assign(window, {
      IntersectionObserver: class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      },
    });
  }
}
