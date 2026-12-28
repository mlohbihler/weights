import type { IDBPObjectStore, StoreNames } from 'idb';
import { nameKey } from '../model/validate';
import type { Exercise, ExerciseName, Workout, WorkoutData } from '../model/types';
import type { Db, WeightsDB } from './schema';

type NameStore = IDBPObjectStore<
  WeightsDB,
  ArrayLike<StoreNames<WeightsDB>>,
  'exerciseNames',
  'readwrite'
>;

/** Exercise names in a workout, keyed by nameKey. If a name appears twice, the last one wins. */
function namesIn(exercises: Exercise[]): Map<string, Exercise> {
  return new Map(exercises.map((e) => [nameKey(e.name), e]));
}

function toEntry(
  locationId: string,
  key: string,
  e: Exercise,
  useCount: number,
  lastUsed: number,
): ExerciseName {
  const base = { locationId, key, name: e.name, useCount, lastUsed };
  if (e.type === 'weights') return { ...base, type: 'weights', unit: e.unit };
  if (e.type === 'hiit') return { ...base, type: 'hiit', measure: e.measure };
  return { ...base, type: 'cardio', metric: e.metric };
}

/** A workout's exercises and the location they belong to ('' for none). */
export type LocatedExercises = Pick<WorkoutData, 'exercises' | 'locationId'>;

/**
 * Updates the name cache for one workout changing from `before` to `after` (undefined:
 * didn't exist, or deleted). Must run inside the same transaction as the workout write.
 * - Names in `after` get their display form, type and unit refreshed and lastUsed = now.
 * - useCount counts workouts, so it only changes when a name enters or leaves this workout.
 * - A name whose count drops to zero is removed.
 * - Moving the workout to another location moves its exercises: they leave the old one.
 */
export async function applyNameChanges(
  store: NameStore,
  before: LocatedExercises | undefined,
  after: LocatedExercises | undefined,
  now: number,
): Promise<void> {
  const from = before?.locationId ?? '';
  const to = after?.locationId ?? '';
  if (before && after && from !== to) {
    await applyNameChanges(store, before, undefined, now);
    await applyNameChanges(store, undefined, after, now);
    return;
  }
  const locationId = after ? to : from;
  const prev = namesIn(before?.exercises ?? []);
  const next = namesIn(after?.exercises ?? []);
  for (const [key, exercise] of next) {
    const existing = await store.get([locationId, key]);
    const useCount = (existing?.useCount ?? 0) + (prev.has(key) && existing ? 0 : 1);
    await store.put(toEntry(locationId, key, exercise, useCount, now));
  }
  for (const key of prev.keys()) {
    if (next.has(key)) continue;
    const existing = await store.get([locationId, key]);
    if (!existing) continue;
    if (existing.useCount <= 1) await store.delete([locationId, key]);
    else await store.put({ ...existing, useCount: existing.useCount - 1 });
  }
}

/** The exercises known at a location ('' for none), most recently used first. */
export async function listNames(db: Db, locationId = ''): Promise<ExerciseName[]> {
  const range = IDBKeyRange.bound([locationId, -Infinity], [locationId, Infinity]);
  return (await db.getAllFromIndex('exerciseNames', 'lastUsed', range)).reverse();
}

/** A location's exercise with this name, matched case- and whitespace-insensitively. */
export function getName(db: Db, name: string, locationId = ''): Promise<ExerciseName | undefined> {
  return db.get('exerciseNames', [locationId, nameKey(name)]);
}

/** The whole name cache for these workouts. */
export function nameEntries(workouts: readonly Workout[]): ExerciseName[] {
  const entries = new Map<string, ExerciseName>();
  for (const w of [...workouts].sort((a, b) => a.updatedAt - b.updatedAt)) {
    const locationId = w.locationId ?? '';
    for (const [key, exercise] of namesIn(w.exercises)) {
      const id = JSON.stringify([locationId, key]);
      const count = (entries.get(id)?.useCount ?? 0) + 1;
      entries.set(id, toEntry(locationId, key, exercise, count, w.updatedAt));
    }
  }
  return [...entries.values()];
}

/** Rebuilds the name cache from scratch from the stored workouts. */
export async function rebuildNames(db: Db): Promise<void> {
  const tx = db.transaction(['workouts', 'exerciseNames'], 'readwrite');
  const entries = nameEntries(await tx.objectStore('workouts').getAll());
  const store = tx.objectStore('exerciseNames');
  await store.clear();
  for (const entry of entries) await store.put(entry);
  await tx.done;
}
