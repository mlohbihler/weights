import { openWeightsDb, type Db } from './schema';

let dbPromise: Promise<Db> | undefined;

/** The app's single database connection, opened on first use. */
export function getDb(): Promise<Db> {
  dbPromise ??= openWeightsDb();
  return dbPromise;
}
