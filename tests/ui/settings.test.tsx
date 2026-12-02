// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { saveWorkout } from '../../src/db/workouts';
import { loadSettings, settings, SETTINGS_KEY } from '../../src/state/settings';
import { Settings } from '../../src/ui/Settings';

beforeEach(async () => {
  localStorage.clear();
  settings.value = loadSettings();
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
});

const saved = (): unknown => JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

describe('Settings', () => {
  it('shows the current settings', () => {
    render(<Settings />);
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Default unit' })).toBeTruthy();
    expect(radio('kg').checked).toBe(true);
    expect(radio('lb').checked).toBe(false);
    expect(screen.getByLabelText('Kilograms')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Pounds')).toHaveProperty('value', '5');
    expect(screen.getByLabelText('Reps in a new drop')).toHaveProperty('value', '3');
  });

  it('changing the default unit applies and saves it', async () => {
    render(<Settings />);
    await userEvent.click(radio('lb'));
    expect(settings.value.defaultUnit).toBe('lb');
    expect(saved()).toEqual({
      defaultUnit: 'lb',
      weightStep: { kg: 5, lb: 5 },
      dropReps: 3,
      firstSetReps: 12,
    });
    expect(radio('lb').checked).toBe(true);
    expect(radio('kg').checked).toBe(false);
  });

  it('changing a weight step applies and saves it, leaving the other unit alone', async () => {
    render(<Settings />);
    await userEvent.selectOptions(screen.getByLabelText('Kilograms'), '2.5');
    expect(settings.value.weightStep).toEqual({ kg: 2.5, lb: 5 });
    expect(saved()).toEqual({
      defaultUnit: 'kg',
      weightStep: { kg: 2.5, lb: 5 },
      dropReps: 3,
      firstSetReps: 12,
    });
    expect(screen.getByLabelText('Kilograms')).toHaveProperty('value', '2.5');
  });

  it('changing the reps in a new drop applies and saves it; Leave empty is 0', async () => {
    render(<Settings />);
    const drop = screen.getByLabelText<HTMLSelectElement>('Reps in a new drop');
    expect([...drop.options].map((o) => o.textContent)).toEqual([
      'Leave empty',
      ...Array.from({ length: 15 }, (_, i) => String(i + 1)),
    ]);
    await userEvent.selectOptions(drop, '5');
    expect(settings.value.dropReps).toBe(5);
    expect(saved()).toEqual({
      defaultUnit: 'kg',
      weightStep: { kg: 5, lb: 5 },
      dropReps: 5,
      firstSetReps: 12,
    });
    await userEvent.selectOptions(drop, 'Leave empty');
    expect(settings.value.dropReps).toBe(0);
    expect(drop.value).toBe('0');
  });

  it('reps in a first set start at 12 and can be changed, or left empty', async () => {
    render(<Settings />);
    const first = screen.getByLabelText<HTMLSelectElement>('Reps in a first set');
    expect(first.value).toBe('12');
    expect(first.options).toHaveLength(31);
    await userEvent.selectOptions(first, '10');
    expect(settings.value.firstSetReps).toBe(10);
    expect(saved()).toMatchObject({ firstSetReps: 10 });
    await userEvent.selectOptions(first, 'Leave empty');
    expect(settings.value.firstSetReps).toBe(0);
  });

  it('offers common steps, and still shows a saved step it does not offer', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ weightStep: { kg: 4.5, lb: 5 } }));
    settings.value = loadSettings();
    render(<Settings />);
    const kg = screen.getByLabelText<HTMLSelectElement>('Kilograms');
    expect([...kg.options].map((o) => o.value)).toEqual([
      '0.5',
      '1',
      '1.25',
      '2',
      '2.5',
      '4.5',
      '5',
      '10',
    ]);
    expect(kg.value).toBe('4.5');
  });

  it('follows a change made in another tab', async () => {
    render(<Settings />);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ defaultUnit: 'lb' }));
    window.dispatchEvent(new StorageEvent('storage', { key: SETTINGS_KEY }));
    await waitFor(() => expect(radio('lb').checked).toBe(true));
    expect(settings.value.defaultUnit).toBe('lb');
  });

  it('shows the version and how many workouts are stored', async () => {
    await saveWorkout(await getDb(), {
      id: 'w',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [{ id: 'e', name: 'Squat', type: 'weights', unit: 'kg', sets: [] }],
    });
    render(<Settings />);
    expect(screen.getByText(/^v\d+\.\d+\.\d+ · \d{4}-\d{2}-\d{2}$/)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByText('Workouts').nextElementSibling?.textContent).toBe('1'),
    );
  });
});
