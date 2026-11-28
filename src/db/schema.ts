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
export const DB_VERSION = 1;

/**
 * Opens (and creates or migrates) the database. Each schema version adds an
 * `if (oldVersion < N)` block; never edit an existing block once it has shipped.
 */
export function openWeightsDb(name = DB_NAME): Promise<Db> {
  return openDB<WeightsDB>(name, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const workouts = db.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        const names = db.createObjectStore('exerciseNames', { keyPath: 'key' });
        names.createIndex('lastUsed', 'lastUsed');
      }
    },
  });
}
