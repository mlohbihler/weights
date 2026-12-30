// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { countWorkouts, getWorkout, saveWorkout } from '../../src/db/workouts';
import type { Exercise, WorkoutData } from '../../src/model/types';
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
  await db.clear('locations');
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
    expect(await screen.findByRole('region', { name: 'Squat' })).toBeTruthy();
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
  /** The exercises' names, whether open or closed. */
  const exerciseNames = () =>
    [...document.querySelectorAll('section.exercise-card')].map((s) =>
      s.getAttribute('aria-label'),
    );
  /** The name field of the only open exercise. */
  const nameField = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Exercise name' });
  const card = (name: string) => screen.getByRole('region', { name });
  /** Copies start as a single line; pressing one opens it. */
  const openCard = async (name: string) => {
    await userEvent.click(within(card(name)).getByRole('button', { name: /Open$/ }));
    // Focus moves to its main button on the next frame; let that happen before typing.
    await waitFor(() => expect(document.activeElement?.className).toContain('start-set'));
  };
  /** Longer than the autosave delay, so a save would have happened. */
  const pastAutosave = () => new Promise((r) => setTimeout(r, 400));

  const locationField = () => screen.getByLabelText<HTMLSelectElement>('Location');
  const centennial = { id: 'cc', name: 'Centennial CC' };
  const home = { id: 'home', name: 'Home' };
  /** Centennial CC with Row (newest), Home with Squat and Curl, and `last` with no location. */
  async function openWithPlaces() {
    const db = await getDb();
    const row: Exercise = { id: 'r', name: 'Row', type: 'weights', unit: 'kg', sets: [] };
    await saveWorkout(db, last);
    await saveWorkout(
      db,
      {
        ...last,
        id: 'h',
        date: '2026-11-10',
        locationId: 'home',
        exercises: last.exercises.filter((e) => e.name !== 'Bike'),
      },
      1,
      home,
    );
    await saveWorkout(
      db,
      { ...last, id: 'c', date: '2026-11-20', locationId: 'cc', exercises: [row] },
      1,
      centennial,
    );
    navigate('/workout/new', { replace: true });
    render(<Routed />);
    await screen.findByText('Exercises from your last workout at Centennial CC (Fri, Nov 20).');
    await within(locationField()).findByRole('option', { name: 'Home' });
  }

  it('starts at the location used last, with the exercises of the last workout there', async () => {
    await openWithPlaces(); // the very last workout has no location
    expect(locationField().selectedOptions[0]?.textContent).toBe('Centennial CC');
    expect(exerciseNames()).toEqual(['Row']);
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(3); // a location alone doesn't save it
  });

  it("picking another location brings that one's exercises instead", async () => {
    await openWithPlaces();
    await userEvent.selectOptions(locationField(), 'Home');
    await waitFor(() => expect(exerciseNames()).toEqual(['Squat', 'Curl']));
    expect(
      screen.getByText('Exercises from your last workout at Home (Tue, Nov 10).'),
    ).toBeTruthy();
    await userEvent.selectOptions(locationField(), 'None');
    await waitFor(() => expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']));

    // A place never used has none.
    await userEvent.selectOptions(locationField(), 'New location…');
    await userEvent.type(screen.getByPlaceholderText('e.g. Home or a gym'), 'Hotel{Enter}');
    await waitFor(() => expect(exerciseNames()).toEqual([]));
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(3);
    expect(await (await getDb()).count('locations')).toBe(2);
  });

  it('keeps an exercise that was started when the location changes', async () => {
    await openWithPlaces();
    await userEvent.selectOptions(locationField(), 'Home');
    await waitFor(() => expect(exerciseNames()).toEqual(['Squat', 'Curl']));
    await openCard('Curl');
    await userEvent.click(within(card('Curl')).getByRole('button', { name: 'Start set 1' }));
    await within(card('Curl')).findByLabelText('Set 1 reps');
    await userEvent.selectOptions(locationField(), 'None');
    await waitFor(() => expect(exerciseNames()).toEqual(['Curl', 'Squat', 'Bike']));
    await userEvent.selectOptions(locationField(), 'Centennial CC');
    await waitFor(() => expect(exerciseNames()).toEqual(['Curl', 'Row']));
  });

  async function openNew() {
    await saveWorkout(await getDb(), last);
    navigate('/workout/new', { replace: true });
    const view = render(<Routed />);
    await screen.findByText('Exercises from your last workout (Wed, Nov 25).');
    return view;
  }

  it("starts with the last workout's exercises, saving nothing until a set starts", async () => {
    const { unmount } = await openNew();
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    // Each is a single line until it's pressed, with no rows (cardio has a blank interval).
    expect(card('Bike').textContent).toBe('BikeOpen');
    expect(screen.queryByRole('combobox', { name: 'Exercise name' })).toBeNull();
    expect(screen.getByText('Start a set to begin the workout.')).toBeTruthy();

    // An edit that isn't an entry (here the start time) still stores nothing.
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:45' } });
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(1);
    expect(location.hash).toBe('#/workout/new');

    await openCard('Curl');
    expect(screen.getByRole('combobox', { name: 'Unit' })).toHaveProperty('value', 'lb');
    await openCard('Squat');
    const squat = card('Squat');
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
    expect(exerciseNames()).toEqual([]);
    expect(screen.queryByText(/Exercises from your last workout/)).toBeNull();
    expect(screen.getByText('Add an exercise to start the workout.')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '+ Add exercise' }));

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    expect(screen.getByText('Exercises from your last workout (Wed, Nov 25).')).toBeTruthy();
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(1);
    unmount();
  });

  it('an exercise not opened yet has a ✕ that removes it, with Undo', async () => {
    const { unmount } = await openNew();
    await userEvent.click(within(card('Bike')).getByRole('button', { name: 'Remove Bike' }));
    expect(exerciseNames()).toEqual(['Squat', 'Curl']);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    // Once it has entries, it's removed from the open card instead.
    await openCard('Squat');
    await userEvent.click(within(card('Squat')).getByRole('button', { name: 'Start set 1' }));
    await userEvent.click(await within(card('Squat')).findByRole('button', { name: 'End set 1' }));
    await userEvent.click(within(card('Squat')).getByRole('button', { name: 'Done' }));
    expect(within(card('Squat')).queryByRole('button', { name: 'Remove Squat' })).toBeNull();
    unmount();
  });

  it("a renamed copy takes the new name's type, and still isn't saved on its own", async () => {
    const rower = { id: 'r', name: 'Rower', type: 'cardio' as const, metric: 'level' as const };
    await saveWorkout(await getDb(), {
      ...last,
      id: 'older',
      date: '2026-11-01',
      exercises: [{ ...rower, intervals: [{ seconds: 60, value: 5 }] }],
    });
    const { unmount } = await openNew();
    await openCard('Squat');
    const first = nameField();
    await userEvent.clear(first);
    await userEvent.type(first, 'Rower');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => {
      const [renamed] = screen.getAllByRole('region', { name: 'Rower' });
      expect(renamed && within(renamed).getByRole('radio', { name: 'Cardio' })).toHaveProperty(
        'checked',
        true,
      );
    });
    await pastAutosave();
    expect(await countWorkouts(await getDb())).toBe(2);
    expect(location.hash).toBe('#/workout/new');
    unmount();
  });

  it('adding an exercise that is already there goes to it instead', async () => {
    const { unmount } = await openNew();
    const scrolled: (string | undefined)[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: HTMLElement) {
      scrolled.push(this.dataset.exerciseId);
    };
    const bike = screen.getByRole('region', { name: 'Bike' });
    const bikeId = bike.closest<HTMLElement>('[data-exercise-id]')?.dataset.exerciseId;

    // Typed, in different case, then Enter.
    await userEvent.click(screen.getByRole('button', { name: '+ Add exercise' }));
    await userEvent.type(nameField(), 'bike{Enter}');
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    await waitFor(() => expect(scrolled).toEqual([bikeId]));

    // Picked from the suggestions.
    await userEvent.click(screen.getByRole('button', { name: '+ Add exercise' }));
    await userEvent.type(nameField(), 'bik');
    await userEvent.click(await screen.findByRole('option', { name: /Bike/ }));
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    await waitFor(() => expect(scrolled).toEqual([bikeId, bikeId]));
    Element.prototype.scrollIntoView = original;
    unmount();
  });

  it('renaming an exercise to one that is already there puts its name back', async () => {
    const { unmount } = await openNew();
    await openCard('Curl');
    const curl = nameField();
    await userEvent.clear(curl);
    await userEvent.type(curl, 'Squat');
    await userEvent.tab();
    expect(exerciseNames()).toEqual(['Squat', 'Bike', 'Curl']);
    expect(screen.getByText('Squat is already in this workout')).toBeTruthy();
    unmount();
  });

  it('with only cardio copies, the hint says to fill in a time and level', async () => {
    await saveWorkout(await getDb(), { ...last, exercises: last.exercises.slice(1, 2) });
    navigate('/workout/new', { replace: true });
    const { unmount } = render(<Routed />);
    expect(await screen.findByText('Fill in a time and level to begin the workout.')).toBeTruthy();
    unmount();
  });
});
