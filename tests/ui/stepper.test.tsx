// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { Stepper } from '../../src/ui/Stepper';

let onStep: Mock<(direction: -1 | 1) => void>;
let onInput: Mock<(value: string) => void>;
beforeEach(() => {
  vi.useFakeTimers();
  onStep = vi.fn<(direction: -1 | 1) => void>();
  onInput = vi.fn<(value: string) => void>();
  render(
    <Stepper
      value="110"
      placeholder="kg"
      inputMode="decimal"
      label="Set 1 weight"
      lessLabel="5 kg less"
      moreLabel="5 kg more"
      onInput={onInput}
      onStep={onStep}
    />,
  );
});
afterEach(() => vi.useRealTimers());

const minus = () => screen.getByRole('button', { name: '5 kg less' });
const plus = () => screen.getByRole('button', { name: '5 kg more' });

describe('Stepper', () => {
  it('steps once per tap, without the tap also counting as a click', () => {
    fireEvent.pointerDown(minus());
    fireEvent.pointerUp(minus());
    fireEvent.click(minus(), { detail: 1 });
    expect(onStep.mock.calls).toEqual([[-1]]);
  });

  it('does not take focus, so the on-screen keyboard is left alone', () => {
    expect(fireEvent.pointerDown(plus())).toBe(false); // default prevented
  });

  it('repeats while held and stops on release', () => {
    fireEvent.pointerDown(plus());
    vi.advanceTimersByTime(450 + 110 * 3);
    fireEvent.pointerUp(plus());
    const count = onStep.mock.calls.length;
    expect(count).toBe(4); // the tap, then three repeats
    vi.advanceTimersByTime(1000);
    expect(onStep.mock.calls.length).toBe(count);
    expect(onStep.mock.calls.every(([d]) => d === 1)).toBe(true);
  });

  it('stops repeating if the finger slides off', () => {
    fireEvent.pointerDown(plus());
    vi.advanceTimersByTime(450 + 110);
    fireEvent.pointerLeave(plus());
    const count = onStep.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(onStep.mock.calls.length).toBe(count);
  });

  it('works from the keyboard (Enter/Space arrive as a click with detail 0)', () => {
    fireEvent.click(plus(), { detail: 0 });
    expect(onStep.mock.calls).toEqual([[1]]);
  });

  it('passes typing through', () => {
    fireEvent.input(screen.getByLabelText('Set 1 weight'), { target: { value: '112.5' } });
    expect(onInput).toHaveBeenCalledWith('112.5');
  });
});
