import type { LastUse } from '../model/defaults';
import type { Unit, WeightExercise, Workout, WorkoutData } from '../model/types';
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
 * The most recent workout before `before` that has any exercises: the one a new workout
 * copies its exercises from (see copyExercisesFrom). Workouts left without exercises are
 * skipped, since they say nothing about what the next one will be.
 */
export async function findPreviousWorkout(
  db: Db,
  before: WorkoutOrderKey,
): Promise<Workout | undefined> {
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  while (cursor && cursor.value.exercises.length === 0) cursor = await cursor.continue();
  const found = cursor?.value;
  await tx.done;
  return found;
}

/**
 * How an exercise was done in the most recent workout before `before` that has at least
 * one set of it: its unit, and the heaviest and starting weights in that unit. Exercises are matched by
 * name, case-insensitively; cardio exercises with the same name are ignored. If the
 * exercise appears more than once in that workout, the last appearance decides the unit.
 * Walks back through the history newest first and stops at the first match, so it
 * usually reads only a handful of workouts. The editor calls it once when an exercise
 * is named.
 */
export async function findLastUse(
  db: Db,
  name: string,
  before: WorkoutOrderKey,
): Promise<LastUse | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: LastUse | undefined;
  while (cursor && !found) {
    const uses = cursor.value.exercises.filter(
      (e): e is WeightExercise =>
        e.type === 'weights' && nameKey(e.name) === key && e.sets.length > 0,
    );
    const unit = uses[uses.length - 1]?.unit;
    if (unit) {
      const weights = uses
        .filter((e) => e.unit === unit)
        .flatMap((e) => e.sets.flatMap((set) => set.segments.map((seg) => seg.weight)));
      // Sets and segments are in the order they were done, so the first is the start.
      found = { unit, maxWeight: Math.max(...weights), startWeight: weights[0] ?? 0 };
    } else {
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  return found;
}

/** The heaviest weight ever logged for an exercise, in the unit it was logged in. */
export interface MaxWeight {
  weight: number;
  unit: Unit;
}

const KG_PER_LB = 0.45359237;

/**
 * The heaviest weight in any saved workout for the weights exercise named `name`
 * (matched case-insensitively), or undefined if it has never been logged. Weights in
 * kg and lb are compared by mass; the winner keeps the unit it was logged in. Reads
 * every workout, so the editor looks it up once per name, only for unstarted exercises.
 */
export async function findMaxWeight(db: Db, name: string): Promise<MaxWeight | undefined> {
  const key = nameKey(name);
  if (!key) return undefined;
  let best: MaxWeight | undefined;
  let bestKg = -Infinity;
  let cursor = await db.transaction('workouts').store.openCursor();
  while (cursor) {
    for (const e of cursor.value.exercises) {
      if (e.type !== 'weights' || nameKey(e.name) !== key) continue;
      const toKg = e.unit === 'lb' ? KG_PER_LB : 1;
      for (const set of e.sets) {
        for (const seg of set.segments) {
          if (seg.weight * toKg > bestKg) {
            bestKg = seg.weight * toKg;
            best = { weight: seg.weight, unit: e.unit };
          }
        }
      }
    }
    cursor = await cursor.continue();
  }
  return best;
}

/**
 * The level a HIIT exercise started at (its first set) in the most recent workout before
 * `before` that has a set of it, matched by name. Undefined if it has none.
 */
export async function findLastLevel(
  db: Db,
  name: string,
  before: WorkoutOrderKey,
): Promise<number | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: number | undefined;
  while (cursor && found === undefined) {
    for (const e of cursor.value.exercises) {
      if (e.type === 'hiit' && nameKey(e.name) === key && e.sets[0]) found = e.sets[0].level;
    }
    if (found === undefined) cursor = await cursor.continue();
  }
  await tx.done;
  return found;
}

/**
 * Locations of saved workouts, most recent first, each once (matched ignoring case and
 * extra spaces), for the location field's suggestions. Stops after `limit`.
 */
export async function listLocations(db: Db, limit = 20): Promise<string[]> {
  const found = new Map<string, string>();
  const tx = db.transaction('workouts');
  let cursor = await tx.store.index('order').openCursor(null, 'prev');
  while (cursor && found.size < limit) {
    const location = cursor.value.location;
    if (location && !found.has(nameKey(location))) found.set(nameKey(location), location);
    cursor = await cursor.continue();
  }
  await tx.done;
  return [...found.values()];
}
