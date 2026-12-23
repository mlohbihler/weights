import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Exercise,
  ExerciseName,
  HiitExercise,
  HiitMeasure,
  HiitSet,
  Workout,
} from '../model/types';
import { nameKey } from '../model/validate';

/** [date, startTime, id]: the order the history shows; id makes it unique for paging. */
export type WorkoutOrderKey = [string, string, string];

export interface WeightsDB extends DBSchema {
  workouts: {
    key: string;
    value: Workout;
    indexes: { order: WorkoutOrderKey };
  };
  exerciseNames: {
    key: string;
    value: ExerciseName;
    indexes: { lastUsed: number };
  };
}

export type Db = IDBPDatabase<WeightsDB>;

export const DB_NAME = 'weights-db';
export const DB_VERSION = 4;

/** Where the workouts saved before locations existed were done (see version 2). */
export const FIRST_LOCATION = 'Centennial CC';

/**
 * Opens (and creates or migrates) the database. Each schema version adds an
 * `if (oldVersion < N)` block; never edit an existing block once it has shipped.
 */
export function openWeightsDb(name = DB_NAME): Promise<Db> {
  return openDB<WeightsDB>(name, DB_VERSION, {
    async upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        const workouts = db.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        const names = db.createObjectStore('exerciseNames', { keyPath: 'key' });
        names.createIndex('lastUsed', 'lastUsed');
      }
      // Version 2: workouts got a location. Every workout saved before then was done at
      // FIRST_LOCATION, so they get it (one given since is kept). updatedAt stays as it was.
      if (oldVersion >= 1 && oldVersion < 2) {
        let cursor = await tx.objectStore('workouts').openCursor();
        while (cursor) {
          if (!cursor.value.location)
            await cursor.update({ ...cursor.value, location: FIRST_LOCATION });
          cursor = await cursor.continue();
        }
      }
      // Version 3: a HIIT set has a time, a distance or both, rather than one of them chosen
      // for the whole exercise (`measure`) and stored as `amount`.
      if (oldVersion >= 1 && oldVersion < 3) {
        let cursor = await tx.objectStore('workouts').openCursor();
        while (cursor) {
          const w = cursor.value;
          if (w.exercises.some((e) => e.type === 'hiit')) {
            await cursor.update({ ...w, exercises: w.exercises.map(toV3) });
          }
          cursor = await cursor.continue();
        }
        let names = await tx.objectStore('exerciseNames').openCursor();
        while (names) {
          if (names.value.type === 'hiit' && 'measure' in names.value) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { measure, ...rest } = names.value as ExerciseName & { measure?: unknown };
            await names.update(rest as ExerciseName);
          }
          names = await names.continue();
        }
      }
      // Version 4: a HIIT exercise records times or distances again (`measure`), worked out
      // from its sets, which keep whatever they have. The name cache takes the latest one's.
      if (oldVersion >= 1 && oldVersion < 4) {
        const latest = new Map<string, HiitMeasure>();
        let cursor = await tx.objectStore('workouts').index('order').openCursor();
        while (cursor) {
          const w = cursor.value;
          if (w.exercises.some((e) => e.type === 'hiit')) {
            const exercises = w.exercises.map((e) =>
              e.type === 'hiit' ? { ...e, measure: measureOf(e.sets) } : e,
            );
            for (const e of exercises) {
              if (e.type === 'hiit') latest.set(nameKey(e.name), e.measure);
            }
            await cursor.update({ ...w, exercises });
          }
          cursor = await cursor.continue();
        }
        let names = await tx.objectStore('exerciseNames').openCursor();
        while (names) {
          const n = names.value;
          if (n.type === 'hiit') await names.update({ ...n, measure: latest.get(n.key) ?? 'time' });
          names = await names.continue();
        }
      }
    },
  });
}

/** What a version 3 HIIT exercise's sets record: distances only if none has a time. */
function measureOf(sets: HiitSet[]): HiitMeasure {
  const timed = sets.some((s) => s.seconds !== undefined);
  return !timed && sets.some((s) => s.distance !== undefined) ? 'distance' : 'time';
}

/** A HIIT exercise as version 2 stored it. */
interface HiitV2 {
  id: string;
  name: string;
  type: 'hiit';
  measure?: 'time' | 'distance';
  sets: { startedAt: number; endedAt: number; amount?: number; level: number }[];
}

/** An exercise in version 3 form: a HIIT set's `amount` becomes its seconds or distance. */
function toV3(e: Exercise): Exercise {
  if (e.type !== 'hiit') return e;
  const old = e as unknown as HiitV2;
  if (old.measure === undefined) return e;
  // Version 4 works out `measure` again.
  const v3: Omit<HiitExercise, 'measure'> = {
    id: old.id,
    name: old.name,
    type: 'hiit',
    sets: old.sets.map(({ amount, ...set }) =>
      amount === undefined
        ? set
        : old.measure === 'distance'
          ? { ...set, distance: amount }
          : { ...set, seconds: amount },
    ),
  };
  return v3 as Exercise;
}
