import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  Exercise,
  ExerciseName,
  HiitExercise,
  HiitMeasure,
  HiitSet,
  Location,
  Workout,
} from '../model/types';
import { nameKey, normalizeName } from '../model/validate';
import { nameEntries } from './names';

/** [date, startTime, id]: the order the history shows; id makes it unique for paging. */
export type WorkoutOrderKey = [string, string, string];

export interface WeightsDB extends DBSchema {
  workouts: {
    key: string;
    value: Workout;
    /** locationId leaves out workouts with no location. */
    indexes: { order: WorkoutOrderKey; locationId: string };
  };
  /** The locations that workouts point to; one no workout uses any more is removed. */
  locations: {
    key: string;
    value: Location;
  };
  exerciseNames: {
    /** [locationId, key] */
    key: [string, string];
    value: ExerciseName;
    /** [locationId, lastUsed] */
    indexes: { lastUsed: [string, number] };
  };
}

export type Db = IDBPDatabase<WeightsDB>;

export const DB_NAME = 'weights-db';
export const DB_VERSION = 5;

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
          const w = cursor.value as WorkoutV4;
          if (!w.location)
            await cursor.update({ ...w, location: FIRST_LOCATION } as unknown as Workout);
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
      // Version 5: locations are records with ids, which workouts point to, and exercise
      // names belong to a location.
      if (oldVersion < 5) {
        const locations = db.createObjectStore('locations', { keyPath: 'id' });
        const workouts = tx.objectStore('workouts');
        workouts.createIndex('locationId', 'locationId');
        db.deleteObjectStore('exerciseNames');
        const names = db.createObjectStore('exerciseNames', { keyPath: ['locationId', 'key'] });
        names.createIndex('lastUsed', ['locationId', 'lastUsed']);
        const converted = withLocationIds((await workouts.getAll()) as WorkoutV4[]);
        for (const l of converted.locations) await locations.put(l);
        for (const w of converted.workouts) await workouts.put(w);
        for (const n of nameEntries(converted.workouts)) await names.put(n);
      }
    },
  });
}

/** A workout as versions 2 to 4 stored it: the location was just its name. */
export type WorkoutV4 = Omit<Workout, 'locationId'> & { location?: string };

/** Turns version 4 workouts' location names into locations with ids, one per name. */
export function withLocationIds(old: readonly WorkoutV4[]): {
  workouts: Workout[];
  locations: Location[];
} {
  const byName = new Map<string, Location>();
  // Oldest first, so a location is named as it was written most recently.
  const orderOf = (w: WorkoutV4) => `${w.date} ${w.startTime}`;
  for (const w of [...old].sort((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1))) {
    const name = normalizeName(w.location ?? '');
    if (!name) continue;
    const id = byName.get(nameKey(name))?.id ?? crypto.randomUUID();
    byName.set(nameKey(name), { id, name });
  }
  return {
    workouts: old.map(({ location, ...w }) => {
      const found = byName.get(nameKey(location ?? ''));
      return found ? { ...w, locationId: found.id } : w;
    }),
    locations: [...byName.values()],
  };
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
