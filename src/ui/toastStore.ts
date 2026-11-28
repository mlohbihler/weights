import { signal } from '@preact/signals';

export interface ToastMessage {
  id: number;
  message: string;
  action?: { label: string; run: () => void };
}

export const toast = signal<ToastMessage | null>(null);

let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Shows a short message, optionally with an action such as Undo. Replaces any current one. */
export function showToast(message: string, action?: ToastMessage['action'], timeoutMs = 5000) {
  clearTimeout(timer);
  const id = nextId++;
  toast.value = action ? { id, message, action } : { id, message };
  timer = setTimeout(() => {
    if (toast.value?.id === id) toast.value = null;
  }, timeoutMs);
}

export function dismissToast() {
  clearTimeout(timer);
  toast.value = null;
}
