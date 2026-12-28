// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../../src/db/instance';
import { openWeightsDb } from '../../src/db/schema';
import { saveWorkout } from '../../src/db/workouts';
import type { WorkoutData } from '../../src/model/types';
import { toDraft } from '../../src/model/validate';
import { createEditor, type Editor as EditorStore } from '../../src/state/editor';
import { DEFAULT_SETTINGS, settings } from '../../src/state/settings';
import { Editor } from '../../src/ui/Editor';

const workout: WorkoutData = {
  id: 'w',
  date: '2026-11-27',
  startTime: '18:00',
  exercises: [{ id: 'e', name: 'Squat', type: 'weights', unit: 'kg', sets: [] }],
};

let editor: EditorStore;
beforeEach(async () => {
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  await db.clear('locations');
  await saveWorkout(db, workout);
  editor = createEditor(db, toDraft(workout), { existing: true });
});
afterEach(async () => {
  settings.value = { ...DEFAULT_SETTINGS };
  await editor.dispose({ save: false });
});

const menuButton = () => screen.getByRole('button', { name: 'Workout options' });

describe('location', () => {
  const field = () => screen.getByLabelText<HTMLSelectElement>('Location');
  const options = () => [...field().options].map((o) => o.textContent);

  it('can be one used before, a new one, or none', async () => {
    const db = await getDb();
    const gym = { id: 'g', name: 'Gym' };
    await saveWorkout(db, { ...workout, id: 'old', date: '2026-11-20', locationId: 'g' }, 1, gym);
    render(<Editor editor={editor} />);
    await waitFor(() => expect(options()).toEqual(['None', 'Gym', 'New location…']));
    await userEvent.selectOptions(field(), 'New location…');
    await userEvent.type(screen.getByPlaceholderText('e.g. Home or a gym'), ' My  home {Enter}');
    await waitFor(() => expect(field().selectedOptions[0]?.textContent).toBe('My home'));
    await editor.flush();
    const id = (await db.get('workouts', 'w'))?.locationId ?? '';
    expect(await db.get('locations', id)).toEqual({ id, name: 'My home' });
    // An exercise already in the workout stays.
    expect(editor.draft.value.exercises).toHaveLength(1);

    // Typing a known name picks that one; leaving it empty changes nothing.
    await userEvent.selectOptions(field(), 'New location…');
    await userEvent.type(screen.getByPlaceholderText('e.g. Home or a gym'), 'gym{Enter}');
    expect(editor.draft.value.location).toEqual(gym);
    await userEvent.selectOptions(field(), 'New location…');
    await userEvent.type(screen.getByPlaceholderText('e.g. Home or a gym'), 'x{Escape}');
    expect(field().value).toBe('g');
    await userEvent.selectOptions(field(), 'None');
    await editor.flush();
    expect(await db.get('workouts', 'w')).not.toHaveProperty('locationId');
  });
});

describe('workout menu', () => {
  it('opens with focus on its item; Escape closes it and refocuses the button', async () => {
    render(<Editor editor={editor} />);
    await userEvent.click(menuButton());
    const menu = await screen.findByRole('menu', { name: 'Workout options' });
    expect(document.activeElement).toBe(within(menu).getByRole('menuitem'));
    expect(menuButton().getAttribute('aria-expanded')).toBe('true');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it('pressing the button again, or anywhere else, closes it', async () => {
    render(<Editor editor={editor} />);
    await userEvent.click(menuButton());
    await screen.findByRole('menu');
    await new Promise((r) => setTimeout(r, 0)); // the outside listener is attached next tick
    await userEvent.click(menuButton());
    expect(screen.queryByRole('menu')).toBeNull();

    await userEvent.click(menuButton());
    await screen.findByRole('menu');
    await new Promise((r) => setTimeout(r, 0));
    await userEvent.click(screen.getByLabelText('Date'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Delete… closes the menu and asks for confirmation', async () => {
    render(<Editor editor={editor} />);
    await userEvent.click(menuButton());
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete workout…' }));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Delete workout?' })).toBeTruthy();
  });
});

describe('editor', () => {
  it('the page heading is the workout day', () => {
    render(<Editor editor={editor} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Fri, Nov 27');
    expect(screen.getByRole('link', { name: 'Back to workouts' }).getAttribute('href')).toBe('#/');
  });

  it('+ Add exercise uses the default unit from settings', async () => {
    settings.value = { ...DEFAULT_SETTINGS, defaultUnit: 'lb' };
    render(<Editor editor={editor} />);
    await userEvent.click(screen.getByRole('button', { name: '+ Add exercise' }));
    // Only the new exercise is open; the one not started yet is a single line.
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveProperty('value', 'lb');
  });

  it('an ended workout has no + Add exercise until it is resumed', async () => {
    const ended = createEditor(
      await getDb(),
      toDraft({ ...workout, endTime: '19:00', endedAt: Date.now() }),
      { existing: true },
    );
    try {
      render(<Editor editor={ended} />);
      expect(screen.queryByRole('button', { name: '+ Add exercise' })).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Resume' }));
      expect(screen.getByRole('button', { name: '+ Add exercise' })).toBeTruthy();
    } finally {
      await ended.dispose({ save: false });
    }
  });

  it('the ended line says where the workout was done', async () => {
    const data = { ...workout, endTime: '19:00', endedAt: Date.now(), locationId: 'h' };
    const draft = toDraft(data, { id: 'h', name: 'Home' });
    const ended = createEditor(await getDb(), draft, { existing: true });
    try {
      const { unmount } = render(<Editor editor={ended} />);
      expect(screen.getByText(/^Ended at 19:00 · 1h 00m · Home$/)).toBeTruthy();
      unmount();
      // After the Resume window: the time range line.
      ended.update((d) => ({ ...d, endedAt: 0 }));
      render(<Editor editor={ended} />);
      expect(screen.getByText('18:00–19:00 · 1h 00m · Home')).toBeTruthy();
    } finally {
      await ended.dispose({ save: false });
    }
  });

  it('the next Start set shows the rest since the last set, ticking, without changing its name', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      const now = Date.now();
      const loaded = toDraft({
        ...workout,
        exercises: [
          {
            id: 'e',
            name: 'Squat',
            type: 'weights',
            unit: 'kg',
            sets: [
              {
                startedAt: now - 70_000,
                endedAt: now - 65_000,
                segments: [{ reps: 5, weight: 100 }],
              },
            ],
          },
        ],
      });
      const open = { ...loaded, exercises: loaded.exercises.map((e) => ({ ...e, closed: false })) };
      const timed = createEditor(await getDb(), open, { existing: true });
      try {
        render(<Editor editor={timed} />);
        const start = screen.getByRole('button', { name: 'Start set 2' });
        expect(start.textContent).toBe('Start set 21:05');
        act(() => void vi.advanceTimersByTime(2000));
        expect(start.textContent).toBe('Start set 21:07');
      } finally {
        await timed.dispose({ save: false });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('alternated exercises (a superset) each time their own rest', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      const now = Date.now();
      const set = (endedAgo: number) => ({
        startedAt: now - endedAgo - 5_000,
        endedAt: now - endedAgo,
        segments: [{ reps: 10, weight: 50 }],
      });
      const loaded = toDraft({
        ...workout,
        exercises: [
          { id: 'a', name: 'Curl', type: 'weights', unit: 'kg', sets: [set(90_000)] },
          { id: 'b', name: 'Pushdown', type: 'weights', unit: 'kg', sets: [set(30_000)] },
          { id: 'c', name: 'Row', type: 'weights', unit: 'kg', sets: [] },
        ],
      });
      const open = { ...loaded, exercises: loaded.exercises.map((e) => ({ ...e, closed: false })) };
      const timed = createEditor(await getDb(), open, { existing: true });
      try {
        render(<Editor editor={timed} />);
        const start = (name: string) =>
          within(screen.getByRole('region', { name })).getByRole('button', { name: /^Start set/ });
        expect(start('Curl').textContent).toBe('Start set 21:30');
        expect(start('Pushdown').textContent).toBe('Start set 20:30');
        expect(start('Row').textContent).toBe('Start set 1'); // not started: no timer
      } finally {
        await timed.dispose({ save: false });
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('announces a failed save, but not every routine one', async () => {
    const db = await openWeightsDb(`test-${crypto.randomUUID()}`);
    const failing = createEditor(db, toDraft(workout), { existing: true });
    render(<Editor editor={failing} />);
    const announcer = screen.getByRole('status');
    expect(announcer.textContent).toBe('');

    failing.update((d) => ({ ...d, startTime: '18:05' }));
    await failing.flush();
    expect(screen.getByText('Saved ✓')).toBeTruthy();
    expect(announcer.textContent).toBe('');

    db.close(); // the next save throws
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      failing.update((d) => ({ ...d, startTime: '18:10' }));
      await failing.flush();
      await waitFor(() => expect(announcer.textContent).toBe("Couldn't save the workout"));
      expect(screen.getByText("Couldn't save")).toBeTruthy();
    } finally {
      error.mockRestore();
      await failing.dispose({ save: false });
    }
  });
});
