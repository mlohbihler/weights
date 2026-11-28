// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { getWorkout, saveWorkout } from '../../src/db/workouts';
import { navigate, route } from '../../src/router';
import { activeEditorCount } from '../../src/state/editor';
import { WorkoutPage } from '../../src/ui/WorkoutPage';

/** Renders the page the way app.tsx does: one element for both workout routes. */
function Routed() {
  const r = route.value;
  return r.name === 'workout' || r.name === 'newWorkout' ? (
    <WorkoutPage id={r.name === 'workout' ? r.id : undefined} />
  ) : (
    <p>elsewhere</p>
  );
}

beforeEach(async () => {
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  navigate('/', { replace: true });
});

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
