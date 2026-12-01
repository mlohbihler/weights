/**
 * Shared test setup. Component tests opt into a browser-like DOM with
 * `// @vitest-environment jsdom`; this fills the gaps jsdom has and cleans up renders.
 */
import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';

if (typeof window !== 'undefined') {
  const { cleanup } = await import('@testing-library/preact');
  afterEach(() => cleanup());

  // jsdom has no <dialog> behaviour: model showModal/close and the async close event.
  const proto = window.HTMLDialogElement.prototype as HTMLDialogElement & {
    showModal?: () => void;
  };
  if (!proto.showModal) {
    proto.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
      this.querySelector<HTMLElement>('[autofocus]')?.focus();
    };
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute('open')) return;
      this.removeAttribute('open');
      setTimeout(() => {
        // Use the dialog's own window: if a test file ends before this fires, the global
        // Event may already be another realm's, which jsdom rejects (an unhandled error).
        const view = this.ownerDocument.defaultView;
        if (view) this.dispatchEvent(new view.Event('close'));
      }, 0);
    };
  }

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
