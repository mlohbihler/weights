// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'preact/hooks';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { Menu } from '../../src/ui/Menu';

/** A button that toggles a three-item menu, closed the way the app's owners close it. */
function Harness({ onClose }: { onClose: (returnFocus: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button type="button">Before</button>
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)}>
        Options
      </button>
      {open && (
        <Menu
          label="Things"
          anchor={button}
          onClose={(returnFocus) => {
            onClose(returnFocus);
            setOpen(false);
            if (returnFocus) button.current?.focus();
          }}
        >
          <button type="button" role="menuitem">
            One
          </button>
          <button type="button" role="menuitem">
            Two
          </button>
          <button type="button" role="menuitem">
            Three
          </button>
        </Menu>
      )}
      <button type="button">After</button>
    </>
  );
}

let onClose: Mock<(returnFocus: boolean) => void>;
const item = (name: string) => screen.getByRole('menuitem', { name });
const tick = () => new Promise((r) => setTimeout(r, 0));

async function open() {
  onClose = vi.fn();
  render(<Harness onClose={onClose} />);
  await userEvent.click(screen.getByRole('button', { name: 'Options' }));
  await screen.findByRole('menu', { name: 'Things' });
  await tick(); // the outside-press listener is attached on the next tick
}

describe('Menu', () => {
  it('moves focus to the first item when it opens', async () => {
    await open();
    expect(document.activeElement).toBe(item('One'));
  });

  it('arrow keys move between the items, wrapping; Home and End jump to the ends', async () => {
    await open();
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(item('Two'));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(item('One'));
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(item('Three'));
    await userEvent.keyboard('{Home}');
    expect(document.activeElement).toBe(item('One'));
    await userEvent.keyboard('{End}');
    expect(document.activeElement).toBe(item('Three'));
  });

  it('Escape closes it and asks for focus to go back to the button', async () => {
    await open();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Options' }));
  });

  it('a press outside closes it without moving focus', async () => {
    await open();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Before' }));
    expect(onClose).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('pressing its button again closes it, rather than closing and reopening it', async () => {
    await open();
    await userEvent.click(screen.getByRole('button', { name: 'Options' }));
    await tick();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when focus moves out of it', async () => {
    await open();
    await userEvent.keyboard('{End}');
    await userEvent.tab(); // from the last item on to "After"
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'After' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(onClose).toHaveBeenCalledWith(false);
  });
});
