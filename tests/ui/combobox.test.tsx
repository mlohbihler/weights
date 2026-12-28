// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { useState } from 'preact/hooks';
import { describe, expect, it, vi } from 'vitest';
import type { ExerciseName } from '../../src/model/types';
import { Combobox } from '../../src/ui/Combobox';

const n = (name: string, type: 'weights' | 'cardio' = 'weights'): ExerciseName =>
  type === 'weights'
    ? { locationId: '', key: name.toLowerCase(), name, type, unit: 'kg', lastUsed: 0, useCount: 1 }
    : {
        locationId: '',
        key: name.toLowerCase(),
        name,
        type,
        metric: 'level',
        lastUsed: 0,
        useCount: 1,
      };

// Most recent first.
const names = [n('Step machine', 'cardio'), n('Chest press'), n('Leg press'), n('Squat')];

function Harness({ onPick = vi.fn(), onOpen = vi.fn() }) {
  const [value, setValue] = useState('');
  return (
    <Combobox
      label="Exercise name"
      value={value}
      names={names}
      onInput={setValue}
      onPick={onPick}
      onOpen={onOpen}
    />
  );
}

const input = () => screen.getByRole('combobox', { name: 'Exercise name' });
const options = () => screen.queryAllByRole('option').map((o) => o.textContent);

describe('Combobox', () => {
  it('opens on focus with the most recent names, and asks for fresh names', async () => {
    const onOpen = vi.fn();
    render(<Harness onOpen={onOpen} />);
    await userEvent.click(input());
    expect(input().getAttribute('aria-expanded')).toBe('true');
    expect(options()).toEqual(['Step machinecardio', 'Chest presskg', 'Leg presskg', 'Squatkg']);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('filters as you type and highlights the match', async () => {
    render(<Harness />);
    await userEvent.type(input(), 'pr');
    expect(options()).toEqual(['Chest presskg', 'Leg presskg']);
    expect(screen.getAllByRole('option')[0]?.querySelector('mark')?.textContent).toBe('pr');
  });

  it('picks with the arrow keys and Enter, then closes and leaves the field', async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await userEvent.type(input(), 'press');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(input().getAttribute('aria-activedescendant')).toBe(
      screen.getAllByRole('option')[1]?.id,
    );
    await userEvent.keyboard('{Enter}');
    expect(input()).toHaveProperty('value', 'Leg press');
    expect(onPick).toHaveBeenCalledWith(names[2]);
    expect(input().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).not.toBe(input());
  });

  it('picks on press without the field losing focus first', async () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await userEvent.click(input());
    const option = screen.getAllByRole('option')[0];
    if (!option) throw new Error('no option');
    const notCancelled = fireEvent.pointerDown(option);
    expect(notCancelled).toBe(false); // default prevented: no blur before the pick
    expect(input()).toHaveProperty('value', 'Step machine');
    expect(onPick).toHaveBeenCalledWith(names[0]);
  });

  it('closes with Escape and accepts new names', async () => {
    render(<Harness />);
    await userEvent.type(input(), 'Deadlift');
    expect(options()).toEqual([]);
    expect(input()).toHaveProperty('value', 'Deadlift');
    await userEvent.clear(input());
    await userEvent.type(input(), 'squ');
    expect(input().getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });

  it('hides the list when the only suggestion is what is already typed', async () => {
    render(<Harness />);
    await userEvent.type(input(), 'squat');
    expect(input().getAttribute('aria-expanded')).toBe('false');
  });
});
