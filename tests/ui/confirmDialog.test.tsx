// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '../../src/ui/ConfirmDialog';

function setup() {
  const onConfirm = vi.fn<() => void>();
  const onCancel = vi.fn<() => void>();
  render(
    <ConfirmDialog
      title="Delete workout?"
      message="Delete the workout from Fri 27 Nov, 18:00? This can't be undone."
      confirmLabel="Delete"
      danger
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  const dialog = document.querySelector('dialog');
  if (!dialog) throw new Error('no dialog');
  return { onConfirm, onCancel, dialog };
}

describe('ConfirmDialog', () => {
  it('opens modally with Cancel focused, so Enter never confirms by accident', () => {
    const { dialog } = setup();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect(screen.getByRole('button', { name: 'Delete' }).className).toContain('danger');
  });

  it('Delete confirms', async () => {
    const { onConfirm, onCancel } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('Cancel, Escape (the dialog closing) and the backdrop all cancel', async () => {
    const { onCancel, dialog } = setup();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    dialog.close(); // what Escape does, with or without a cancel event
    await new Promise((r) => setTimeout(r, 10));
    expect(onCancel).toHaveBeenCalledTimes(2);

    fireEvent.click(dialog); // a click whose target is the dialog itself is on the backdrop
    expect(onCancel).toHaveBeenCalledTimes(3);
  });

  it('clicks inside the dialog are not taken as backdrop clicks', () => {
    const { onCancel } = setup();
    fireEvent.click(screen.getByText(/can't be undone/));
    expect(onCancel).not.toHaveBeenCalled();
  });
});
