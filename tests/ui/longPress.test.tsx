// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { HOLD_MS, useLongPress } from '../../src/ui/useLongPress';

function Harness({ onLongPress, onTap }: { onLongPress: () => void; onTap: () => void }) {
  const handlers = useLongPress(onLongPress);
  return (
    <div data-testid="row" {...handlers}>
      <button type="button" data-long-press onClick={onTap}>
        1
      </button>
      <span>8 at 110</span>
      <input aria-label="reps" />
      <button type="button">ⓘ</button>
    </div>
  );
}

let onLongPress: Mock<() => void>;
let onTap: Mock<() => void>;
beforeEach(() => {
  vi.useFakeTimers();
  onLongPress = vi.fn<() => void>();
  onTap = vi.fn<() => void>();
  render(<Harness onLongPress={onLongPress} onTap={onTap} />);
});
afterEach(() => vi.useRealTimers());

const press = (el: Element, x = 10, y = 10) =>
  fireEvent.pointerDown(el, { button: 0, clientX: x, clientY: y });

describe('useLongPress', () => {
  it('fires after holding, not before', () => {
    press(screen.getByText('8 at 110'));
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(onLongPress).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('a short press does nothing', () => {
    const text = screen.getByText('8 at 110');
    press(text);
    vi.advanceTimersByTime(200);
    fireEvent.pointerUp(text);
    vi.advanceTimersByTime(HOLD_MS);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('moving (e.g. scrolling) cancels it', () => {
    const text = screen.getByText('8 at 110');
    press(text, 10, 10);
    fireEvent.pointerMove(text, { clientX: 10, clientY: 40 });
    vi.advanceTimersByTime(HOLD_MS);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('ignores presses that start on fields and ordinary buttons', () => {
    press(screen.getByLabelText('reps'));
    press(screen.getByText('ⓘ'));
    vi.advanceTimersByTime(HOLD_MS);
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('swallows the click that ends a long press on the set number', () => {
    const number = screen.getByText('1');
    press(number);
    vi.advanceTimersByTime(HOLD_MS);
    fireEvent.pointerUp(number);
    fireEvent.click(number, { detail: 1 });
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onTap).not.toHaveBeenCalled();
    // The next, ordinary tap goes through.
    press(number);
    fireEvent.pointerUp(number);
    fireEvent.click(number, { detail: 1 });
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('never swallows keyboard activation', () => {
    const number = screen.getByText('1');
    press(number);
    vi.advanceTimersByTime(HOLD_MS);
    fireEvent.click(number, { detail: 0 });
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('fires once when the system long-press (contextmenu) follows the timer', () => {
    const text = screen.getByText('8 at 110');
    press(text);
    vi.advanceTimersByTime(HOLD_MS);
    const notCancelled = fireEvent.contextMenu(text);
    expect(notCancelled).toBe(false);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });

  it('a later context-menu request (e.g. the keyboard menu key) still works', () => {
    const text = screen.getByText('8 at 110');
    press(text);
    vi.advanceTimersByTime(HOLD_MS);
    expect(onLongPress).toHaveBeenCalledTimes(1);
    // No click followed (normal on Android); a while later, a contextmenu with no press.
    vi.advanceTimersByTime(5_000);
    fireEvent.contextMenu(text);
    expect(onLongPress).toHaveBeenCalledTimes(2);
  });

  it('a right-click opens it straight away', () => {
    const text = screen.getByText('8 at 110');
    fireEvent.pointerDown(text, { button: 2 });
    fireEvent.contextMenu(text);
    expect(onLongPress).toHaveBeenCalledTimes(1);
  });
});
