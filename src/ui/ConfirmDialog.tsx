import { useEffect, useRef } from 'preact/hooks';

interface Props {
  title: string;
  message: string;
  confirmLabel: string;
  /** Styles the confirm button as destructive. */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A modal confirmation built on <dialog>. Cancel has focus by default, and Escape or a
 * click on the backdrop cancels, so the destructive action always takes a deliberate tap.
 * Render it only while it should be shown.
 */
export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      class="confirm"
      aria-labelledby="confirm-title"
      aria-describedby="confirm-message"
      // Escape may close the dialog without a cancel event (Chrome skips it when there
      // has been no user activation since it opened), so treat any close as Cancel.
      // When the parent unmounts us after Confirm, the listener is already gone.
      onClose={onCancel}
      onClick={(e) => {
        if (e.target === ref.current) onCancel(); // backdrop
      }}
    >
      {/* The dialog itself has no padding, so a click whose target is the dialog is on the backdrop. */}
      <div class="confirm-body">
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-message">{message}</p>
        <div class="confirm-actions">
          <button type="button" class="button" autofocus onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            class={`button ${danger ? 'danger' : 'primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
