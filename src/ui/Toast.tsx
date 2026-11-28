import { dismissToast, toast } from './toastStore';

export function Toast() {
  const t = toast.value;
  if (!t) return null;
  return (
    <div class="toast" role="status" aria-live="polite">
      <span>{t.message}</span>
      {t.action && (
        <button
          type="button"
          class="toast-action"
          onClick={() => {
            t.action?.run();
            dismissToast();
          }}
        >
          {t.action.label}
        </button>
      )}
    </div>
  );
}
