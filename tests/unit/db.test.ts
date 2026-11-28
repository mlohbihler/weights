import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { getName, listNames, rebuildNames } from '../../src/db/names';
import { openWeightsDb, type Db } from '../../src/db/schema';
import {
  deleteWorkout,
  getWorkout,
  listWorkouts,
  restoreWorkout,
  saveWorkout,
} from '../../src/db/workouts';
import type { Exercise, WeightExercise, WorkoutData } from '../../src/model/types';

const chest: WeightExercise = {
  id: 'e1',
  name: 'Chest press',
  type: 'weights',
  unit: 'kg',
  sets: [{ at: 1, segments: [{ reps: 12, weight: 120 }] }],
};
const step: Exercise = {
  id: 'e2',
  name: 'Step machine',
  type: 'cardio',
  metric: 'level',
  intervals: [{ seconds: 90, value: 10 }],
};

function workout(id: string, date: string, startTime: string, exercises: Exercise[]): WorkoutData {
  return { id, date, startTime, exercises };
}

let db: Db;
beforeEach(async () => {
  db = await openWeightsDb(`test-${crypto.randomUUID()}`);
});

describe('workouts', () => {
  it('saves, reads back and stamps updatedAt', async () => {
    const data = workout('a', '2026-11-27', '18:00', [chest]);
    await saveWorkout(db, data, 1000);
    expect(await getWorkout(db, 'a')).toEqual({ ...data, updatedAt: 1000 });
  });

  it('lists newest first by date then start time, allowing several per date', async () => {
    await saveWorkout(db, workout('old', '2026-11-20', '07:00', [chest]));
    await saveWorkout(db, workout('pm', '2026-11-27', '18:00', [chest]));
    await saveWorkout(db, workout('am', '2026-11-27', '06:30', [chest]));
    expect((await listWorkouts(db)).map((w) => w.id)).toEqual(['pm', 'am', 'old']);
  });

  it('replaces on save with the same id', async () => {
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest]), 1);
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest, step]), 2);
    const all = await listWorkouts(db);
    expect(all).toHaveLength(1);
    expect(all[0]?.exercises).toHaveLength(2);
  });

  it('deletes and restores', async () => {
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest]), 5);
    const deleted = await deleteWorkout(db, 'a');
    expect(await getWorkout(db, 'a')).toBeUndefined();
    expect(await listNames(db)).toEqual([]);

    if (!deleted) throw new Error('expected the deleted workout back');
    await restoreWorkout(db, deleted);
    expect(await getWorkout(db, 'a')).toEqual(deleted);
    expect((await getName(db, 'chest press'))?.useCount).toBe(1);
  });

  it('deleting a missing workout returns undefined', async () => {
    expect(await deleteWorkout(db, 'nope')).toBeUndefined();
  });
});

describe('exercise name cache', () => {
  it('records names with type and unit, most recent first', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 100);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [step]), 200);
    const names = await listNames(db);
    expect(names.map((n) => n.name)).toEqual(['Step machine', 'Chest press']);
    expect(names[1]).toMatchObject({ type: 'weights', unit: 'kg', useCount: 1, lastUsed: 100 });
    expect(names[0]).toMatchObject({ type: 'cardio', metric: 'level' });
  });

  it('counts workouts, not autosaves', async () => {
    const a = workout('a', '2026-11-20', '18:00', [chest]);
    await saveWorkout(db, a, 1);
    await saveWorkout(db, a, 2);
    await saveWorkout(db, a, 3);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 4);
    expect(await getName(db, 'Chest press')).toMatchObject({ useCount: 2, lastUsed: 4 });
  });

  it('matches names case- and whitespace-insensitively and keeps the latest spelling and unit', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 1);
    const renamed: Exercise = { ...chest, id: 'e9', name: 'Chest Press', unit: 'lb' };
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [renamed]), 2);
    const names = await listNames(db);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatchObject({ name: 'Chest Press', unit: 'lb', useCount: 2 });
  });

  it('drops a name when its last use is removed', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, step]), 1);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 2);
    // Remove step machine from workout a: it was only used there.
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 3);
    expect(await getName(db, 'step machine')).toBeUndefined();
    // Delete b: chest press is still used by a.
    await deleteWorkout(db, 'b');
    expect((await getName(db, 'chest press'))?.useCount).toBe(1);
  });

  it('counts a name used twice in one workout once', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, { ...chest, id: 'e3' }]));
    expect((await getName(db, 'chest press'))?.useCount).toBe(1);
  });

  it('rebuilds from the stored workouts', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, step]), 10);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 20);
    const before = await listNames(db);
    await db.clear('exerciseNames');
    await rebuildNames(db);
    expect(await listNames(db)).toEqual(before);
  });
});
