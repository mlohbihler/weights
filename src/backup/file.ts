import { rebuildNames } from '../db/names';
import type { Db } from '../db/schema';
import type { Exercise, Workout } from '../model/types';
import { isValidDate, isValidTime } from '../model/time';
import { parseSettings, type Settings } from '../state/settings';

/**
 * The database version whose workouts a backup holds. When DB_VERSION goes up, raise this
 * and make parseBackup convert older backups as the schema's upgrade does (a test fails
 * until it's raised), so that old backups can always be restored.
 */
export const BACKUP_DATA_VERSION = 4;

/** Everything worth keeping. The name cache isn't: it's rebuilt from the workouts. */
export interface BackupContents {
  workouts: Workout[];
  settings: Settings;
}

export async function readContents(db: Db, settings: Settings): Promise<BackupContents> {
  return { workouts: await db.getAll('workouts'), settings };
}

/** The backup file: the contents, with what's needed to recognise and read them later. */
export function formatBackup(contents: BackupContents, now: Date): string {
  return JSON.stringify({
    app: 'weights',
    dataVersion: BACKUP_DATA_VERSION,
    savedAt: now.toISOString(),
    ...contents,
  });
}

type Rec = Record<string, unknown>;
const isRecord = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isOptional = (v: unknown, check: (v: unknown) => boolean) => v === undefined || check(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isListOf = (v: unknown, check: (r: Rec) => boolean) =>
  Array.isArray(v) && v.every((x) => isRecord(x) && check(x));

const isTimed = (s: Rec) => isNumber(s.startedAt) && isNumber(s.endedAt);

function isExercise(e: Rec): e is Rec & Exercise {
  if (!isString(e.id) || !isString(e.name)) return false;
  if (e.type === 'weights') {
    return (
      (e.unit === 'kg' || e.unit === 'lb') &&
      isListOf(
        e.sets,
        (s) => isTimed(s) && isListOf(s.segments, (g) => isNumber(g.reps) && isNumber(g.weight)),
      )
    );
  }
  if (e.type === 'cardio') {
    return (
      e.metric === 'level' && isListOf(e.intervals, (i) => isNumber(i.seconds) && isNumber(i.value))
    );
  }
  return (
    e.type === 'hiit' &&
    (e.measure === 'time' || e.measure === 'distance') &&
    isListOf(
      e.sets,
      (s) =>
        isTimed(s) &&
        isNumber(s.level) &&
        isOptional(s.seconds, isNumber) &&
        isOptional(s.distance, isNumber),
    )
  );
}

function isWorkout(w: unknown): w is Workout {
  return (
    isRecord(w) &&
    isString(w.id) &&
    w.id !== '' &&
    isString(w.date) &&
    isValidDate(w.date) &&
    isString(w.startTime) &&
    isValidTime(w.startTime) &&
    isOptional(w.endTime, isString) &&
    isOptional(w.endedAt, isNumber) &&
    isOptional(w.location, isString) &&
    isNumber(w.updatedAt) &&
    isListOf(w.exercises, isExercise)
  );
}

/** Reads a backup file. Throws an Error with a message for the user if it can't be used. */
export function parseBackup(text: string): BackupContents {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    file = undefined;
  }
  if (!isRecord(file) || file.app !== 'weights' || !isNumber(file.dataVersion)) {
    throw new Error("That file isn't a Weights backup.");
  }
  if (file.dataVersion > BACKUP_DATA_VERSION) {
    throw new Error('That backup is from a newer version of the app. Update the app first.');
  }
  const { workouts } = file;
  if (!Array.isArray(workouts) || !workouts.every(isWorkout)) {
    throw new Error('That backup is damaged, so nothing was restored.');
  }
  return { workouts, settings: parseSettings(JSON.stringify(file.settings ?? null)) };
}

/**
 * Adds a backup's workouts to the database: ones that are missing, and ones changed more
 * recently in the backup than here. Never deletes a workout or replaces a newer one, so
 * restoring the wrong backup loses nothing. Resolves to how many were added or updated.
 */
export async function restoreWorkouts(db: Db, workouts: readonly Workout[]): Promise<number> {
  const tx = db.transaction('workouts', 'readwrite');
  let restored = 0;
  for (const w of workouts) {
    const here = await tx.store.get(w.id);
    if (here && here.updatedAt >= w.updatedAt) continue;
    await tx.store.put(w);
    restored++;
  }
  await tx.done;
  if (restored > 0) await rebuildNames(db);
  return restored;
}
