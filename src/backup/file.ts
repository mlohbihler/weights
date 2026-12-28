import { rebuildNames } from '../db/names';
import { withLocationIds, type Db, type WorkoutV4 } from '../db/schema';
import type { Exercise, Location, Workout } from '../model/types';
import { isValidDate, isValidTime } from '../model/time';
import { nameKey } from '../model/validate';
import { parseSettings, type Settings } from '../state/settings';

/**
 * The database version whose workouts a backup holds. When DB_VERSION goes up, raise this
 * and make parseBackup convert older backups as the schema's upgrade does (a test fails
 * until it's raised), so that old backups can always be restored.
 */
export const BACKUP_DATA_VERSION = 5;

/** Everything worth keeping. The name cache isn't: it's rebuilt from the workouts. */
export interface BackupContents {
  workouts: Workout[];
  locations: Location[];
  settings: Settings;
}

export async function readContents(db: Db, settings: Settings): Promise<BackupContents> {
  const tx = db.transaction(['workouts', 'locations']);
  const [workouts, locations] = await Promise.all([
    tx.objectStore('workouts').getAll(),
    tx.objectStore('locations').getAll(),
  ]);
  return { workouts, locations, settings };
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

/** A workout in the current form, or version 4's (with the location's name). */
function isWorkout(w: unknown): w is Workout & WorkoutV4 {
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
    isOptional(w.locationId, isString) &&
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
  const settings = parseSettings(JSON.stringify(file.settings ?? null));
  if (file.dataVersion < 5) return { ...withLocationIds(workouts), settings };
  const { locations } = file;
  if (!isListOf(locations, (l) => isString(l.id) && isString(l.name))) {
    throw new Error('That backup is damaged, so nothing was restored.');
  }
  return { workouts, locations: locations as Location[], settings };
}

/**
 * Adds a backup's workouts to the database: ones that are missing, and ones changed more
 * recently in the backup than here. Never deletes a workout or replaces a newer one, so
 * restoring the wrong backup loses nothing. Resolves to how many were added or updated.
 */
export async function restoreWorkouts(
  db: Db,
  { workouts, locations }: Pick<BackupContents, 'workouts' | 'locations'>,
): Promise<number> {
  const tx = db.transaction(['workouts', 'locations'], 'readwrite');
  const store = tx.objectStore('workouts');
  const places = tx.objectStore('locations');
  // A location that's here under another id (another device's) is the same place.
  const here = await places.getAll();
  const target = new Map<string, Location>();
  for (const l of locations) {
    const same =
      here.find((x) => x.id === l.id) ?? here.find((x) => nameKey(x.name) === nameKey(l.name));
    target.set(l.id, same ?? l);
  }
  let restored = 0;
  for (const w of workouts) {
    const current = await store.get(w.id);
    if (current && current.updatedAt >= w.updatedAt) continue;
    const location = target.get(w.locationId ?? '');
    if (location) await places.put(location);
    await store.put(location ? { ...w, locationId: location.id } : w);
    restored++;
    const left = current?.locationId;
    if (left && (await store.index('locationId').count(left)) === 0) await places.delete(left);
  }
  await tx.done;
  if (restored > 0) await rebuildNames(db);
  return restored;
}
