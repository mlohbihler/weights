import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ExerciseName, Workout } from '../model/types';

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
export const DB_VERSION = 2;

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
    },
  });
}
