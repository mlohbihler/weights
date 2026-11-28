import type { Workout, WorkoutData } from '../model/types';
import { applyNameChanges } from './names';
import type { Db } from './schema';

async function put(db: Db, workout: Workout, now: number): Promise<void> {
  const tx = db.transaction(['workouts', 'exerciseNames'], 'readwrite');
  const workouts = tx.objectStore('workouts');
  const previous = await workouts.get(workout.id);
  await workouts.put(workout);
  await applyNameChanges(
    tx.objectStore('exerciseNames'),
    previous?.exercises ?? [],
    workout.exercises,
    now,
  );
  await tx.done;
}

/** Creates or replaces a workout and updates the name cache in one transaction. */
export async function saveWorkout(db: Db, data: WorkoutData, now = Date.now()): Promise<Workout> {
  const workout: Workout = { ...data, updatedAt: now };
  await put(db, workout, now);
  return workout;
}

/** Puts back a workout returned by deleteWorkout (for Undo), keeping its updatedAt. */
export function restoreWorkout(db: Db, workout: Workout, now = Date.now()): Promise<void> {
  return put(db, workout, now);
}

export function getWorkout(db: Db, id: string): Promise<Workout | undefined> {
  return db.get('workouts', id);
}

/** All workouts, newest first (by date, then start time). */
export async function listWorkouts(db: Db): Promise<Workout[]> {
  return (await db.getAllFromIndex('workouts', 'dateTime')).reverse();
}

/** Deletes a workout and returns it so it can be restored; undefined if it didn't exist. */
export async function deleteWorkout(db: Db, id: string): Promise<Workout | undefined> {
  const tx = db.transaction(['workouts', 'exerciseNames'], 'readwrite');
  const workouts = tx.objectStore('workouts');
  const previous = await workouts.get(id);
  if (previous) {
    await workouts.delete(id);
    await applyNameChanges(tx.objectStore('exerciseNames'), previous.exercises, [], 0);
  }
  await tx.done;
  return previous;
}
