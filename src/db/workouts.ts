import type { LastUse } from '../model/defaults';
import type {
  Interval,
  Location,
  Unit,
  WeightExercise,
  Workout,
  WorkoutData,
} from '../model/types';
import { nameKey } from '../model/validate';
import { applyNameChanges } from './names';
import type { Db, WorkoutOrderKey } from './schema';

/**
 * Creates or replaces a workout, and updates the name cache and locations with it, in one
 * transaction. `location` is the one it points to, stored if it's new. A location that no
 * workout uses any more is removed.
 */
export async function saveWorkout(
  db: Db,
  data: WorkoutData,
  now = Date.now(),
  location?: Location,
): Promise<Workout> {
  const workout: Workout = { ...data, updatedAt: now };
  const tx = db.transaction(['workouts', 'exerciseNames', 'locations'], 'readwrite');
  const workouts = tx.objectStore('workouts');
  const previous = await workouts.get(workout.id);
  await workouts.put(workout);
  await applyNameChanges(tx.objectStore('exerciseNames'), previous, workout, now);
  const locations = tx.objectStore('locations');
  if (location && location.id === workout.locationId && !(await locations.get(location.id))) {
    await locations.put(location);
  }
  const left = previous?.locationId;
  if (left && (await workouts.index('locationId').count(left)) === 0) await locations.delete(left);
  await tx.done;
  return workout;
}

/** Whether a workout was done at a location ('' for workouts with none). */
const isAt = (w: Workout, locationId: string) => (w.locationId ?? '') === locationId;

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
  const tx = db.transaction(['workouts', 'exerciseNames', 'locations'], 'readwrite');
  const workouts = tx.objectStore('workouts');
  const previous = await workouts.get(id);
  if (previous) {
    await workouts.delete(id);
    await applyNameChanges(tx.objectStore('exerciseNames'), previous, undefined, 0);
    const left = previous.locationId;
    if (left && (await workouts.index('locationId').count(left)) === 0)
      await tx.objectStore('locations').delete(left);
  }
  await tx.done;
  return previous !== undefined;
}

/**
 * The most recent workout before `before` at a location ('' for none) that has any
 * exercises: the one a new workout
 * copies its exercises from (see copyExercisesFrom). Workouts left without exercises are
 * skipped, since they say nothing about what the next one will be.
 */
export async function findPreviousWorkout(
  db: Db,
  before: WorkoutOrderKey,
  locationId = '',
): Promise<Workout | undefined> {
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  while (cursor && !(isAt(cursor.value, locationId) && cursor.value.exercises.length > 0))
    cursor = await cursor.continue();
  const found = cursor?.value;
  await tx.done;
  return found;
}

/**
 * How a location's exercise was done in the most recent workout there before `before` that has at least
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
  locationId = '',
): Promise<LastUse | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: LastUse | undefined;
  while (cursor && !found) {
    const here = isAt(cursor.value, locationId) ? cursor.value.exercises : [];
    const uses = here.filter(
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
 * The heaviest weight in any saved workout at a location ('' for none) for the weights exercise named `name`
 * (matched case-insensitively), or undefined if it has never been logged. Weights in
 * kg and lb are compared by mass; the winner keeps the unit it was logged in. Reads
 * every workout, so the editor looks it up once per name, only for unstarted exercises.
 */
export async function findMaxWeight(
  db: Db,
  name: string,
  locationId = '',
): Promise<MaxWeight | undefined> {
  const key = nameKey(name);
  if (!key) return undefined;
  let best: MaxWeight | undefined;
  let bestKg = -Infinity;
  let cursor = await db.transaction('workouts').store.openCursor();
  while (cursor) {
    for (const e of isAt(cursor.value, locationId) ? cursor.value.exercises : []) {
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
 * `before` at the location that has a set of it, matched by name. Undefined if it has none.
 */
export async function findLastLevel(
  db: Db,
  name: string,
  before: WorkoutOrderKey,
  locationId = '',
): Promise<number | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: number | undefined;
  while (cursor && found === undefined) {
    for (const e of isAt(cursor.value, locationId) ? cursor.value.exercises : []) {
      if (e.type === 'hiit' && nameKey(e.name) === key && e.sets[0]) found = e.sets[0].level;
    }
    if (found === undefined) cursor = await cursor.continue();
  }
  await tx.done;
  return found;
}

/**
 * A cardio exercise's rows (its set, then any drops) in the most recent workout before
 * `before` at the location that has some, matched by name. Undefined if there is none.
 */
export async function findLastCardio(
  db: Db,
  name: string,
  before: WorkoutOrderKey,
  locationId = '',
): Promise<Interval[] | undefined> {
  const key = nameKey(name);
  const tx = db.transaction('workouts');
  let cursor = await tx.store
    .index('order')
    .openCursor(IDBKeyRange.upperBound(before, true), 'prev');
  let found: Interval[] | undefined;
  while (cursor && !found) {
    for (const e of isAt(cursor.value, locationId) ? cursor.value.exercises : []) {
      if (e.type === 'cardio' && nameKey(e.name) === key && e.intervals.length > 0) {
        found = e.intervals;
      }
    }
    if (!found) cursor = await cursor.continue();
  }
  await tx.done;
  return found;
}

/** Every location, the one used in the most recent workout first. */
export async function listLocations(db: Db): Promise<Location[]> {
  const tx = db.transaction(['workouts', 'locations']);
  const left = new Map((await tx.objectStore('locations').getAll()).map((l) => [l.id, l]));
  const found: Location[] = [];
  let cursor = await tx.objectStore('workouts').index('order').openCursor(null, 'prev');
  // Stops once all are found, so it usually reads only a few workouts.
  while (cursor && left.size > 0) {
    const location = left.get(cursor.value.locationId ?? '');
    if (location) {
      found.push(location);
      left.delete(location.id);
    }
    cursor = await cursor.continue();
  }
  await tx.done;
  return [...found, ...left.values()];
}
