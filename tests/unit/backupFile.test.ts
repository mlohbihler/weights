import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BACKUP_DATA_VERSION,
  formatBackup,
  parseBackup,
  restoreWorkouts,
} from '../../src/backup/file';
import { getName } from '../../src/db/names';
import { DB_VERSION, openWeightsDb, type Db } from '../../src/db/schema';
import type { Workout } from '../../src/model/types';
import { DEFAULT_SETTINGS } from '../../src/state/settings';

const at = { startedAt: 1, endedAt: 2 };
const home = { id: 'home', name: 'Home' };
const here = { id: 'here', name: 'Here' };
const workout = (id: string, updatedAt: number, locationId = 'home'): Workout => ({
  id,
  date: '2026-12-01',
  startTime: '18:00',
  endTime: '19:00',
  endedAt: 3,
  locationId,
  updatedAt,
  exercises: [
    {
      id: 'a',
      name: 'Squat',
      type: 'weights',
      unit: 'kg',
      sets: [{ ...at, segments: [{ reps: 8, weight: 97.5 }] }],
    },
    {
      id: 'b',
      name: 'Bike',
      type: 'cardio',
      metric: 'level',
      intervals: [{ seconds: 60, value: 5 }],
    },
    {
      id: 'c',
      name: 'Rower',
      type: 'hiit',
      measure: 'time',
      sets: [{ ...at, seconds: 30, level: 8 }],
    },
  ],
});
const settings = { ...DEFAULT_SETTINGS, defaultUnit: 'lb' as const };
const format = (workouts: Workout[]) =>
  formatBackup({ workouts, locations: [home], settings }, new Date(0));

describe('backup file', () => {
  it('reads back what was written', () => {
    const contents = { workouts: [workout('w', 5)], locations: [home], settings };
    expect(parseBackup(format(contents.workouts))).toEqual(contents);
  });

  // If this fails, the schema changed: make parseBackup convert backups from before it,
  // as the upgrade in schema.ts does, then raise BACKUP_DATA_VERSION.
  it('holds the current database version', () => {
    expect(BACKUP_DATA_VERSION).toBe(DB_VERSION);
  });

  it('reads backups from before locations had ids', () => {
    const w: Partial<Workout> = workout('w', 5);
    delete w.locationId;
    const old = {
      app: 'weights',
      dataVersion: 4,
      workouts: [{ ...w, location: 'Home' }],
      settings,
    };
    const { workouts, locations } = parseBackup(JSON.stringify(old));
    expect(locations).toEqual([{ id: expect.any(String) as string, name: 'Home' }]);
    expect(workouts).toEqual([{ ...w, locationId: locations[0]?.id }]);
  });

  it('refuses other files, newer backups and damaged ones', () => {
    expect(() => parseBackup('nope')).toThrow("isn't a Weights backup");
    expect(() => parseBackup('{"workouts":[]}')).toThrow("isn't a Weights backup");
    const file = JSON.parse(format([workout('w', 5)])) as { workouts: object[] };
    expect(() => parseBackup(JSON.stringify({ ...file, dataVersion: 99 }))).toThrow('newer');
    for (const bad of [{ date: 'x' }, { exercises: [{ id: 'a', name: 'Squat' }] }, { id: 7 }]) {
      const workouts = [{ ...file.workouts[0], ...bad }];
      expect(() => parseBackup(JSON.stringify({ ...file, workouts }))).toThrow('damaged');
    }
  });
});

describe('restoreWorkouts', () => {
  let db: Db;
  beforeEach(async () => {
    db = await openWeightsDb(`test-${crypto.randomUUID()}`);
  });
  afterEach(() => db.close());

  it('adds missing workouts and newer versions, and removes or overwrites nothing else', async () => {
    await db.put('locations', home);
    await db.put('locations', here);
    await db.put('workouts', workout('mine', 1));
    await db.put('workouts', workout('edited since', 9, 'here'));
    await db.put('workouts', workout('older here', 1, 'here'));
    // Another device's backup, with an id of its own for the same place.
    const theirs = { id: 'theirs', name: 'home' };
    const restored = await restoreWorkouts(db, {
      workouts: [
        workout('missing', 5, 'theirs'),
        workout('edited since', 5, 'theirs'),
        workout('older here', 5, 'theirs'),
      ],
      locations: [theirs, { id: 'unused', name: 'Unused' }],
    });
    expect(restored).toBe(2);
    const all = await db.getAll('workouts');
    expect(Object.fromEntries(all.map((w) => [w.id, [w.updatedAt, w.locationId]]))).toEqual({
      mine: [1, 'home'],
      'edited since': [9, 'here'],
      'older here': [5, 'home'],
      missing: [5, 'home'],
    });
    // The suggestions follow.
    expect(await getName(db, 'squat', 'home')).toMatchObject({ useCount: 3, unit: 'kg' });
    expect(await db.getAll('locations')).toEqual([here, home]);
  });
});
