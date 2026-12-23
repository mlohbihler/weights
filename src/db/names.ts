import type { IDBPObjectStore, StoreNames } from 'idb';
import { nameKey } from '../model/validate';
import type { Exercise, ExerciseName } from '../model/types';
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

function toEntry(key: string, e: Exercise, useCount: number, lastUsed: number): ExerciseName {
  const base = { key, name: e.name, useCount, lastUsed };
  if (e.type === 'weights') return { ...base, type: 'weights', unit: e.unit };
  if (e.type === 'hiit') return { ...base, type: 'hiit', measure: e.measure };
  return { ...base, type: 'cardio', metric: e.metric };
}

/**
 * Updates the name cache for one workout changing from `before` to `after` exercises.
 * Must run inside the same transaction as the workout write.
 * - Names in `after` get their display form, type and unit refreshed and lastUsed = now.
 * - useCount counts workouts, so it only changes when a name enters or leaves this workout.
 * - A name whose count drops to zero is removed.
 */
export async function applyNameChanges(
  store: NameStore,
  before: Exercise[],
  after: Exercise[],
  now: number,
): Promise<void> {
  const prev = namesIn(before);
  const next = namesIn(after);
  for (const [key, exercise] of next) {
    const existing = await store.get(key);
    const useCount = (existing?.useCount ?? 0) + (prev.has(key) && existing ? 0 : 1);
    await store.put(toEntry(key, exercise, useCount, now));
  }
  for (const key of prev.keys()) {
    if (next.has(key)) continue;
    const existing = await store.get(key);
    if (!existing) continue;
    if (existing.useCount <= 1) await store.delete(key);
    else await store.put({ ...existing, useCount: existing.useCount - 1 });
  }
}

/** All known names, most recently used first (for the combo box). */
export async function listNames(db: Db): Promise<ExerciseName[]> {
  return (await db.getAllFromIndex('exerciseNames', 'lastUsed')).reverse();
}

/** The cache entry for a name, matched case- and whitespace-insensitively. */
export function getName(db: Db, name: string): Promise<ExerciseName | undefined> {
  return db.get('exerciseNames', nameKey(name));
}

/** Rebuilds the name cache from scratch from the stored workouts. */
export async function rebuildNames(db: Db): Promise<void> {
  const tx = db.transaction(['workouts', 'exerciseNames'], 'readwrite');
  const workouts = await tx.objectStore('workouts').getAll();
  workouts.sort((a, b) => a.updatedAt - b.updatedAt);
  const entries = new Map<string, ExerciseName>();
  for (const w of workouts) {
    for (const [key, exercise] of namesIn(w.exercises)) {
      const count = (entries.get(key)?.useCount ?? 0) + 1;
      entries.set(key, toEntry(key, exercise, count, w.updatedAt));
    }
  }
  const store = tx.objectStore('exerciseNames');
  await store.clear();
  for (const entry of entries.values()) await store.put(entry);
  await tx.done;
}
