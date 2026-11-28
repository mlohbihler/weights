import type { LastWeights } from '../model/defaults';
import type { Workout, WorkoutData } from '../model/types';
import { nameKey } from '../model/validate';
import { applyNameChanges } from './names';
import type { Db, WorkoutOrderKey } from './schema';

/** Creates or replaces a workout and updates the name cache in one transaction. */
export async function saveWorkout(db: Db, data: WorkoutData, now = Date.now()): Promise<Workout> {
  const workout: Workout = { ...data, updatedAt: now };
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
  return workout;
}

export function getWorkout(db: Db, id: string): Promise<Workout | undefined> {
  return db.get('workouts', id);
}

export interface WorkoutPage {
  /** Newest first (by date, then start time). */
  workouts: Workout[];
  /** Pass as `after` to get the next (older) page; undefined when there are no more. */
  next?: WorkoutOrderKey;
}

export const DEFAULT_PAGE_SIZE = 30;

/**
 * One page of workouts, newest first. The history screen loads pages as the user
 * scrolls, so the cost of opening the app doesn't grow with years of workouts.
 * Uses a cursor over the ordered index, so each page reads only its own records.
 */
export async function listWorkoutsPage(
  db: Db,
  { after, limit = DEFAULT_PAGE_SIZE }: { after?: WorkoutOrderKey; limit?: number } = {},
): Promise<WorkoutPage> {
  const range = after ? IDBKeyRange.upperBound(after, true) : undefined;
  const tx = db.transaction('workouts');
  let cursor = await tx.store.index('order').openCursor(range, 'prev');
  const workouts: Workout[] = [];
  let next: WorkoutOrderKey | undefined;
  while (cursor) {
    if (workouts.length === limit) {
      const last = workouts[workouts.length - 1];
      if (last) next = [last.date, last.startTime, last.id];
      break;
    }
    workouts.push(cursor.value);
    cursor = await cursor.continue();
  }
  await tx.done;
  return next ? { workouts, next } : { workouts };
}

export function countWorkouts(db: Db): Promise<number> {
  return db.count('workouts');
}

/**
 * Permanently deletes a workout and updates the name cache. There is no undo:
 * the UI must get the user's confirmation first. Returns false if it didn't exist.
 */
export async function deleteWorkout(db: Db, id: string): Promise<boolean> {
  const tx = db.transaction(['workouts', 'exerciseNames'], 'readwrite');
  const workouts = tx.objectStore('workouts');
  const previous = await workouts.get(id);
  if (previous) {
    await workouts.delete(id);
    await applyNameChanges(tx.objectStore('exerciseNames'), previous.exercises, [], 0);
  }
  await tx.done;
  return previous !== undefined;
}

/**
 * The heaviest weight for an exercise in the most recent workout before `before` that
 * has at least one set of it (exercises are matched by name, case-insensitively; cardio
 * exercises with the same name are ignored). Walks back through the history newest
 * first and stops at the first match, so it usually reads only a handful of workouts.
 * The editor calls it when an exercise is named, not per set.
 */
export async function findLastWeights(
  db: Db,
  name: string,
  before: WorkoutOrderKey,
): Promise<LastWeights | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: LastWeights | undefined;
  while (cursor && !found) {
    let max = -Infinity;
    let unit: LastWeights['unit'] | undefined;
    for (const e of cursor.value.exercises) {
      if (e.type !== 'weights' || nameKey(e.name) !== key) continue;
      for (const set of e.sets) {
        for (const seg of set.segments) {
          if (seg.weight > max) {
            max = seg.weight;
            unit = e.unit;
          }
        }
      }
    }
    if (unit) found = { maxWeight: max, unit };
    else cursor = await cursor.continue();
  }
  await tx.done;
  return found;
}
