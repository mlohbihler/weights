// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { countWorkouts, getWorkout, saveWorkout } from '../../src/db/workouts';
import type { WorkoutData } from '../../src/model/types';
import { navigate, route } from '../../src/router';
import { activeEditorCount } from '../../src/state/editor';
import { Toast } from '../../src/ui/Toast';
import { dismissToast } from '../../src/ui/toastStore';
import { WorkoutPage } from '../../src/ui/WorkoutPage';

/** Renders the page the way app.tsx does: one element for both workout routes. */
function Routed() {
  const r = route.value;
  return (
    <>
      {r.name === 'workout' || r.name === 'newWorkout' ? (
        <WorkoutPage id={r.name === 'workout' ? r.id : undefined} />
      ) : (
        <p>elsewhere</p>
      )}
      <Toast />
    </>
  );
}

beforeEach(async () => {
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  navigate('/', { replace: true });
});
afterEach(() => dismissToast());

describe('WorkoutPage', () => {
  it('a new workout keeps its unfinished rows when its URL changes on first save', async () => {
    navigate('/workout/new', { replace: true });
    const { unmount } = render(<Routed />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Add exercise' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start set 1' }));
    await userEvent.type(screen.getByRole('combobox', { name: 'Exercise name' }), 'Squat');

    await waitFor(
      () => {
        expect(location.hash).toMatch(/^#\/workout\/[\w-]+$/);
        expect(location.hash).not.toBe('#/workout/new');
      },
      { timeout: 2000 },
    );
    const id = location.hash.split('/')[2] ?? '';
    // Same editor: the started (unsaved) set and the typed name are still there.
    expect(screen.getByRole('combobox', { name: 'Exercise name' })).toHaveProperty(
      'value',
      'Squat',
    );
    expect(document.querySelectorAll('.set')).toHaveLength(1);
    await waitFor(async () =>
      expect((await getWorkout(await getDb(), id))?.exercises[0]?.name).toBe('Squat'),
    );
    unmount();
  });

  it('"not found" clears when the page moves on to a workout that exists', async () => {
    await saveWorkout(await getDb(), {
      id: 'w1',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [{ id: 'e', name: 'Squat', type: 'weights', unit: 'kg', sets: [] }],
    });
    const { rerender, unmount } = render(<WorkoutPage id="missing" />);
    expect(await screen.findByText('Workout not found')).toBeTruthy();
    rerender(<WorkoutPage id="w1" />);
    expect(await screen.findByRole('combobox', { name: 'Exercise name' })).toHaveProperty(
      'value',
      'Squat',
    );
    expect(screen.queryByText('Workout not found')).toBeNull();
    unmount();
  });

  it('leaving before the database opens does not leave an editor behind', async () => {
    await waitFor(() => expect(activeEditorCount()).toBe(0));
    const { unmount } = render(<WorkoutPage />);
    unmount(); // before the effect's await getDb() resolves
    await new Promise((r) => setTimeout(r, 50));
    expect(activeEditorCount()).toBe(0);
  });

  it('leaving the page disposes its editor', async () => {
    const { unmount } = render(<WorkoutPage />);
    await screen.findByRole('button', { name: '+ Add exercise' });
    expect(activeEditorCount()).toBe(1);
    unmount();
    await waitFor(() => expect(activeEditorCount()).toBe(0));
  });
});

describe('a new workout', () => {
  const last: WorkoutData = {
    id: 'last',
    date: '2026-11-25',
    startTime: '18:00',
    endTime: '19:00',
    exercises: [
      {
        id: 'a',
        name: 'Squat',
        type: 'weights',
        unit: 'kg',
        sets: [{ startedAt: 1, endedAt: 2, segments: [{ reps: 5, weight: 100 }] }],
      },
      {
        id: 'b',
        name: 'Bike',
        type: 'cardio',
        metric: 'level',
        intervals: [{ seconds: 600, value: 8 }],
      },
      {
        id: 'c',
        name: 'Curl',
        type: 'weights',
        unit: 'lb',
        sets: [{ startedAt: 3, endedAt: 4, segments: [{ reps: 10, weight: 30 }] }],
      },
    ],
  };
  const nameFields = () =>
    screen.getAllByRole<HTMLInputElement>('combobox', { name: 'Exercise name' });
  /** Longer than the autosave delay, so a save would have happened. */
  const pastAutosave = () => new Promise((r) => setTimeout(r, 400));

  async function openNew() {
    await saveWorkout(await getDb(), last);
    navigate('/workout/new', { replace: true });
    const view = render(<Routed />);
    await screen.findByText('Exercises from your last workout (Wed, Nov 25).');
    return view;
  }

  it("starts with the last workout's exercises, saving nothing until a set starts", async () => {
    const { unmount } = await openNew();
    expect(nameFields().map((f) => f.value)).toEqual(['Squat', 'Bike', 'Curl']);
    const units = screen.getAllByRole<HTMLSelectElement>('combobox', { name: 'Unit' });
    expect(units.map((u) => u.value)).toEqual(['kg', 'lb']);
    expect(screen.getByText('Start a set to begin the workout.')).toBeTruthy();

    // An edit that isn't an entry (here the start time) still stores nothing.
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:45' } });
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(1);
    expect(location.hash).toBe('#/workout/new');

    const squat = screen.getByRole('region', { name: 'Squat' });
    await userEvent.click(within(squat).getByRole('button', { name: 'Start set 1' }));
    await waitFor(() => expect(location.hash).not.toBe('#/workout/new'), { timeout: 2000 });
    const saved = await getWorkout(await getDb(), location.hash.split('/')[2] ?? '');
    expect(saved?.exercises.map((e) => e.name)).toEqual(['Squat', 'Bike', 'Curl']);
    // The first set starts at last time's weight, as for any exercise.
    expect(within(squat).getByLabelText('Set 1 weight in kg')).toHaveProperty('value', '100');
    expect(screen.queryByText(/Exercises from your last workout/)).toBeNull();
    unmount();
  });

  it('Clear removes the copies, with Undo', async () => {
    const { unmount } = await openNew();
    await userEvent.click(screen.getByRole('button', { name: 'Clear copied exercises' }));
    expect(screen.queryAllByRole('combobox', { name: 'Exercise name' })).toHaveLength(0);
    expect(screen.queryByText(/Exercises from your last workout/)).toBeNull();
    expect(screen.getByText('Add an exercise to start the workout.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add exercise' }));

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(nameFields().map((f) => f.value)).toEqual(['Squat', 'Bike', 'Curl']);
    expect(screen.getByText('Exercises from your last workout (Wed, Nov 25).')).toBeTruthy();
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(1);
    unmount();
  });

  it("a renamed copy takes the new name's type, and still isn't saved on its own", async () => {
    const { unmount } = await openNew();
    const [first] = nameFields();
    if (!first) throw new Error('no copies');
    await userEvent.clear(first);
    await userEvent.type(first, 'Bike');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      const [renamed] = screen.getAllByRole('region', { name: 'Bike' });
      expect(renamed && within(renamed).getByRole('radio', { name: 'Cardio' })).toHaveProperty(
        'checked',
        true,
      );
    });
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(1);
    expect(location.hash).toBe('#/workout/new');
    unmount();
  });

  it('with only cardio copies, the hint says to fill in an interval', async () => {
    await saveWorkout(await getDb(), { ...last, exercises: last.exercises.slice(1, 2) });
    navigate('/workout/new', { replace: true });
    const { unmount } = render(<Routed />);
    expect(await screen.findByText('Fill in an interval to begin the workout.')).toBeTruthy();
    unmount();
  });
});
