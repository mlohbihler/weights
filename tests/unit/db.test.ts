import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { getName, listNames, rebuildNames } from '../../src/db/names';
import { openDB } from 'idb';
import { FIRST_LOCATION, openWeightsDb, type Db } from '../../src/db/schema';
import {
  countWorkouts,
  deleteWorkout,
  findLastUse,
  findMaxWeight,
  findPreviousWorkout,
  getWorkout,
  listLocations,
  listWorkoutsPage,
  saveWorkout,
} from '../../src/db/workouts';
import type { Exercise, Location, WeightExercise, WorkoutData } from '../../src/model/types';

const chest: WeightExercise = {
  id: 'e1',
  name: 'Chest press',
  type: 'weights',
  unit: 'kg',
  sets: [{ startedAt: 1, endedAt: 2, segments: [{ reps: 12, weight: 120 }] }],
};
const step: Exercise = {
  id: 'e2',
  name: 'Step machine',
  type: 'cardio',
  metric: 'level',
  intervals: [{ seconds: 90, value: 10 }],
};

function workout(id: string, date: string, startTime: string, exercises: Exercise[]): WorkoutData {
  return { id, date, startTime, exercises };
}

let db: Db;

const ids = async () => (await listWorkoutsPage(db, { limit: 1000 })).workouts.map((w) => w.id);
beforeEach(async () => {
  db = await openWeightsDb(`test-${crypto.randomUUID()}`);
});

describe('workouts', () => {
  it('saves, reads back and stamps updatedAt', async () => {
    const data = workout('a', '2026-11-27', '18:00', [chest]);
    await saveWorkout(db, data, 1000);
    expect(await getWorkout(db, 'a')).toEqual({ ...data, updatedAt: 1000 });
  });

  it('lists newest first by date then start time, allowing several per date', async () => {
    await saveWorkout(db, workout('old', '2026-11-20', '07:00', [chest]));
    await saveWorkout(db, workout('pm', '2026-11-27', '18:00', [chest]));
    await saveWorkout(db, workout('am', '2026-11-27', '06:30', [chest]));
    expect(await ids()).toEqual(['pm', 'am', 'old']);
  });

  it('replaces on save with the same id', async () => {
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest]), 1);
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest, step]), 2);
    const { workouts } = await listWorkoutsPage(db);
    expect(workouts).toHaveLength(1);
    expect(workouts[0]?.exercises).toHaveLength(2);
  });

  it('deletes a workout and its unused names', async () => {
    await saveWorkout(db, workout('a', '2026-11-27', '18:00', [chest]), 5);
    expect(await deleteWorkout(db, 'a')).toBe(true);
    expect(await getWorkout(db, 'a')).toBeUndefined();
    expect(await listNames(db)).toEqual([]);
  });

  it('deleting a missing workout returns false', async () => {
    expect(await deleteWorkout(db, 'nope')).toBe(false);
  });
});

describe('paging a large history', () => {
  // Three years of near-daily workouts, with a second workout on some days
  // and some sharing an exact start time, to check page boundaries.
  async function seed(): Promise<string[]> {
    const tx = db.transaction('workouts', 'readwrite');
    const expected: { key: string; id: string }[] = [];
    const start = new Date(2024, 0, 1);
    for (let day = 0; day < 1000; day++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + day);
      const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const times = day % 7 === 0 ? ['07:00', '18:00', '18:00'] : ['18:00'];
      times.forEach((startTime, n) => {
        const id = `w${day}-${n}`;
        expected.push({ key: `${date} ${startTime} ${id}`, id });
        void tx.store.put({ ...workout(id, date, startTime, [chest]), updatedAt: 0 });
      });
    }
    await tx.done;
    return expected.sort((a, b) => (a.key < b.key ? 1 : -1)).map((e) => e.id);
  }

  it('walks every workout exactly once, newest first, across pages', async () => {
    const expected = await seed();
    expect(await countWorkouts(db)).toBe(expected.length);

    const seen: string[] = [];
    let page = await listWorkoutsPage(db, { limit: 30 });
    let pages = 1;
    seen.push(...page.workouts.map((w) => w.id));
    while (page.next) {
      expect(page.workouts).toHaveLength(30);
      page = await listWorkoutsPage(db, { after: page.next, limit: 30 });
      pages++;
      seen.push(...page.workouts.map((w) => w.id));
    }
    expect(seen).toEqual(expected);
    expect(pages).toBe(Math.ceil(expected.length / 30));
  });

  it('has no next page when the last page is exactly full', async () => {
    for (const id of ['a', 'b']) await saveWorkout(db, workout(id, '2026-11-27', '18:00', [chest]));
    const page = await listWorkoutsPage(db, { limit: 2 });
    expect(page.workouts).toHaveLength(2);
    expect(page.next).toBeUndefined();
  });
});

/** A weights exercise with one set per entry of `weights` (each set's segment weights). */
const press = (weights: number[][], unit: 'kg' | 'lb' = 'kg', name = 'Chest press'): Exercise => ({
  id: crypto.randomUUID(),
  name,
  type: 'weights',
  unit,
  sets: weights.map((ws) => ({
    startedAt: 0,
    endedAt: 1,
    segments: ws.map((weight) => ({ reps: 8, weight })),
  })),
});

describe('findLastUse', () => {
  const now: [string, string, string] = ['2026-11-27', '18:00', 'current'];

  it('finds the heaviest weight, drop segments included, in the most recent earlier workout', async () => {
    await saveWorkout(db, workout('old', '2026-11-13', '18:00', [press([[140]])]));
    await saveWorkout(
      db,
      workout('last', '2026-11-20', '18:00', [press([[100], [120, 110], [115]])]),
    );
    expect(await findLastUse(db, 'chest PRESS', now)).toEqual({
      maxWeight: 120,
      startWeight: 100,
      unit: 'kg',
    });
  });

  it('uses workout order, not save order, and ignores the current and later workouts', async () => {
    await saveWorkout(db, workout('last', '2026-11-20', '18:00', [press([[100]])]), 2);
    await saveWorkout(db, workout('older', '2026-11-01', '18:00', [press([[90]])]), 3); // edited later
    await saveWorkout(db, workout('current', '2026-11-27', '18:00', [press([[200]])]), 4);
    await saveWorkout(db, workout('future', '2026-12-04', '18:00', [press([[300]])]), 5);
    expect(await findLastUse(db, 'Chest press', now)).toEqual({
      maxWeight: 100,
      startWeight: 100,
      unit: 'kg',
    });
  });

  it('skips workouts where the exercise has no sets, and same-named cardio', async () => {
    await saveWorkout(db, workout('with', '2026-11-13', '18:00', [press([[95]], 'lb')]));
    await saveWorkout(db, workout('named-only', '2026-11-20', '07:00', [press([])]));
    await saveWorkout(
      db,
      workout('cardio', '2026-11-20', '18:00', [
        {
          id: 'c',
          name: 'Chest press',
          type: 'cardio',
          metric: 'level',
          intervals: [{ seconds: 60, value: 500 }],
        },
        press([[999]], 'kg', 'Squat'),
      ]),
    );
    expect(await findLastUse(db, 'Chest press', now)).toEqual({
      maxWeight: 95,
      startWeight: 95,
      unit: 'lb',
    });
  });

  it('takes the unit from the last use, and the max in that unit', async () => {
    await saveWorkout(
      db,
      workout('w', '2026-11-20', '18:00', [press([[300]], 'lb'), press([[100]], 'kg')]),
    );
    expect(await findLastUse(db, 'Chest press', now)).toEqual({
      unit: 'kg',
      maxWeight: 100,
      startWeight: 100,
    });
  });

  it('takes the max across the exercise appearing twice in one workout', async () => {
    await saveWorkout(db, workout('w', '2026-11-20', '18:00', [press([[100]]), press([[105]])]));
    expect(await findLastUse(db, 'Chest press', now)).toMatchObject({
      maxWeight: 105,
      startWeight: 100,
    });
  });

  it('returns undefined with no history', async () => {
    expect(await findLastUse(db, 'Chest press', now)).toBeUndefined();
  });
});

describe('findMaxWeight', () => {
  it('finds the heaviest weight in any workout, drops included, matching names case-insensitively', async () => {
    await saveWorkout(db, workout('a', '2026-11-01', '18:00', [press([[100], [110, 140]])]));
    await saveWorkout(
      db,
      workout('b', '2026-11-20', '18:00', [press([[120]], 'kg', 'CHEST press')]),
    );
    await saveWorkout(db, workout('c', '2026-12-04', '18:00', [press([[130]])]));
    expect(await findMaxWeight(db, ' chest  Press ')).toEqual({ weight: 140, unit: 'kg' });
  });

  it('compares kg and lb by mass and keeps the unit it was logged in', async () => {
    await saveWorkout(db, workout('a', '2026-11-01', '18:00', [press([[100]], 'kg')]));
    await saveWorkout(db, workout('b', '2026-11-20', '18:00', [press([[225]], 'lb')]));
    expect(await findMaxWeight(db, 'Chest press')).toEqual({ weight: 225, unit: 'lb' }); // 102 kg
    await saveWorkout(db, workout('c', '2026-11-27', '18:00', [press([[105]], 'kg')]));
    expect(await findMaxWeight(db, 'Chest press')).toEqual({ weight: 105, unit: 'kg' });
  });

  it('ignores other exercises, same-named cardio, and names with no sets', async () => {
    await saveWorkout(
      db,
      workout('a', '2026-11-20', '18:00', [
        press([]),
        press([[999]], 'kg', 'Squat'),
        {
          id: 'c',
          name: 'Chest press',
          type: 'cardio',
          metric: 'level',
          intervals: [{ seconds: 60, value: 500 }],
        },
      ]),
    );
    expect(await findMaxWeight(db, 'Chest press')).toBeUndefined();
    expect(await findMaxWeight(db, '')).toBeUndefined();
  });
});

const gym = { id: 'gym', name: 'Gym' };
const home = { id: 'home', name: 'Home' };
/** Saves a workout at a location. */
const saveAt = (l: Location | undefined, w: WorkoutData, now?: number) =>
  saveWorkout(db, l ? { ...w, locationId: l.id } : w, now, l);

describe('locations', () => {
  it('are stored with their first workout and listed most recent first', async () => {
    await saveAt(gym, workout('a', '2026-11-01', '18:00', [chest]));
    await saveAt(home, workout('b', '2026-11-03', '18:00', [chest]));
    await saveAt(undefined, workout('c', '2026-11-04', '18:00', [chest]));
    expect(await listLocations(db)).toEqual([home, gym]);
    await saveAt(gym, workout('d', '2026-11-05', '18:00', [chest]));
    expect(await listLocations(db)).toEqual([gym, home]);
  });

  it('go when no workout uses them any more', async () => {
    await saveAt(gym, workout('a', '2026-11-01', '18:00', [chest]));
    await saveAt(gym, workout('b', '2026-11-02', '18:00', [chest]));
    await saveAt(home, workout('a', '2026-11-01', '18:00', [chest])); // moved
    expect(await listLocations(db)).toEqual([gym, home]);
    await deleteWorkout(db, 'b');
    expect(await listLocations(db)).toEqual([home]);
  });

  it('have exercises of their own', async () => {
    const pounds: WeightExercise = {
      ...chest,
      unit: 'lb',
      sets: [{ startedAt: 1, endedAt: 2, segments: [{ reps: 5, weight: 300 }] }],
    };
    await saveAt(gym, workout('a', '2026-11-01', '18:00', [chest, step]), 1);
    await saveAt(home, workout('b', '2026-11-02', '18:00', [pounds]), 2);
    const names = async (at?: string) => (await listNames(db, at)).map((n) => n.name);
    expect(await names('gym')).toEqual(['Step machine', 'Chest press']);
    expect(await names('home')).toEqual(['Chest press']);
    expect(await names()).toEqual([]);
    expect(await getName(db, 'chest press', 'gym')).toMatchObject({ unit: 'kg', useCount: 1 });
    expect(await getName(db, 'chest press', 'home')).toMatchObject({ unit: 'lb', useCount: 1 });

    const now: [string, string, string] = ['2026-11-27', '18:00', 'current'];
    expect(await findMaxWeight(db, 'Chest press', 'gym')).toEqual({ weight: 120, unit: 'kg' });
    expect(await findLastUse(db, 'Chest press', now, 'gym')).toMatchObject({ unit: 'kg' });
    expect(await findLastUse(db, 'Chest press', now, 'home')).toMatchObject({ unit: 'lb' });
    expect(await findLastUse(db, 'Chest press', now)).toBeUndefined();
    expect((await findPreviousWorkout(db, now, 'gym'))?.id).toBe('a');
    expect(await findPreviousWorkout(db, now)).toBeUndefined();
  });

  it("take a workout's exercises along when it moves", async () => {
    await saveAt(gym, workout('a', '2026-11-01', '18:00', [chest]), 1);
    await saveAt(gym, workout('b', '2026-11-02', '18:00', [chest, step]), 2);
    await saveAt(home, workout('b', '2026-11-02', '18:00', [chest, step]), 3);
    expect(await getName(db, 'chest press', 'gym')).toMatchObject({ useCount: 1 });
    expect(await getName(db, 'step machine', 'gym')).toBeUndefined();
    expect(await getName(db, 'step machine', 'home')).toMatchObject({ useCount: 1 });
  });
});

describe('findPreviousWorkout', () => {
  const now: [string, string, string] = ['2026-11-27', '18:00', 'current'];
  const previousId = async () => (await findPreviousWorkout(db, now))?.id;

  it('finds the most recent earlier workout, ignoring the current and later ones', async () => {
    await saveWorkout(db, workout('older', '2026-11-20', '18:00', [chest]));
    await saveWorkout(db, workout('last', '2026-11-27', '07:00', [chest, step]));
    await saveWorkout(db, workout('current', '2026-11-27', '18:00', [step]));
    await saveWorkout(db, workout('later', '2026-11-28', '07:00', [step]));
    expect(await previousId()).toBe('last');
  });

  it('skips workouts without exercises', async () => {
    await saveWorkout(db, workout('last', '2026-11-20', '18:00', [chest]));
    await saveWorkout(db, workout('emptied', '2026-11-25', '18:00', []));
    expect(await previousId()).toBe('last');
  });

  it('returns undefined when there is no earlier workout with exercises', async () => {
    expect(await previousId()).toBeUndefined();
    await saveWorkout(db, workout('emptied', '2026-11-25', '18:00', []));
    expect(await previousId()).toBeUndefined();
  });
});

describe('exercise name cache', () => {
  it('records names with type and unit, most recent first', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 100);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [step]), 200);
    const names = await listNames(db);
    expect(names.map((n) => n.name)).toEqual(['Step machine', 'Chest press']);
    expect(names[1]).toMatchObject({ type: 'weights', unit: 'kg', useCount: 1, lastUsed: 100 });
    expect(names[0]).toMatchObject({ type: 'cardio', metric: 'level' });
  });

  it('counts workouts, not autosaves', async () => {
    const a = workout('a', '2026-11-20', '18:00', [chest]);
    await saveWorkout(db, a, 1);
    await saveWorkout(db, a, 2);
    await saveWorkout(db, a, 3);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 4);
    expect(await getName(db, 'Chest press')).toMatchObject({ useCount: 2, lastUsed: 4 });
  });

  it('matches names case- and whitespace-insensitively and keeps the latest spelling and unit', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 1);
    const renamed: Exercise = { ...chest, id: 'e9', name: 'Chest Press', unit: 'lb' };
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [renamed]), 2);
    const names = await listNames(db);
    expect(names).toHaveLength(1);
    expect(names[0]).toMatchObject({ name: 'Chest Press', unit: 'lb', useCount: 2 });
  });

  it('drops a name when its last use is removed', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, step]), 1);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 2);
    // Remove step machine from workout a: it was only used there.
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest]), 3);
    expect(await getName(db, 'step machine')).toBeUndefined();
    // Delete b: chest press is still used by a.
    await deleteWorkout(db, 'b');
    expect((await getName(db, 'chest press'))?.useCount).toBe(1);
  });

  it('counts a name used twice in one workout once', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, { ...chest, id: 'e3' }]));
    expect((await getName(db, 'chest press'))?.useCount).toBe(1);
  });

  it('rebuilds from the stored workouts', async () => {
    await saveWorkout(db, workout('a', '2026-11-20', '18:00', [chest, step]), 10);
    await saveWorkout(db, workout('b', '2026-11-27', '18:00', [chest]), 20);
    const before = await listNames(db);
    await db.clear('exerciseNames');
    await rebuildNames(db);
    expect(await listNames(db)).toEqual(before);
  });
});

describe('version 2 update', () => {
  it('gives workouts saved before locations existed the first location', async () => {
    const name = `test-${crypto.randomUUID()}`;
    // A database as version 1 left it.
    const v1 = await openDB(name, 1, {
      upgrade(old) {
        const workouts = old.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        old
          .createObjectStore('exerciseNames', { keyPath: 'key' })
          .createIndex('lastUsed', 'lastUsed');
      },
    });
    await v1.put('workouts', { ...workout('a', '2026-11-01', '18:00', [chest]), updatedAt: 5 });
    await v1.put('workouts', {
      ...workout('b', '2026-11-02', '18:00', [chest]),
      location: 'Home',
      updatedAt: 6,
    });
    v1.close();

    const updated = await openWeightsDb(name);
    const placeOf = async (id: string) =>
      updated.get('locations', (await updated.get('workouts', id))?.locationId ?? '');
    expect((await updated.get('workouts', 'a'))?.updatedAt).toBe(5);
    expect((await placeOf('a'))?.name).toBe(FIRST_LOCATION);
    expect((await placeOf('b'))?.name).toBe('Home');
    updated.close();
    // Only once: a workout left without one later stays that way.
    const again = await openWeightsDb(name);
    await again.put('workouts', { ...workout('c', '2026-11-03', '18:00', [chest]), updatedAt: 7 });
    again.close();
    expect((await (await openWeightsDb(name)).get('workouts', 'c'))?.locationId).toBeUndefined();
  });

  it('a new database starts empty', async () => {
    const fresh = await openWeightsDb(`test-${crypto.randomUUID()}`);
    expect(await fresh.count('workouts')).toBe(0);
  });
});

describe('version 3 and 4 updates', () => {
  it("turn a HIIT set's amount into its time or distance, keeping which one it was", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const v2 = await openDB(name, 2, {
      upgrade(old) {
        const workouts = old.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        old
          .createObjectStore('exerciseNames', { keyPath: 'key' })
          .createIndex('lastUsed', 'lastUsed');
      },
    });
    const set = { startedAt: 1, endedAt: 2, amount: 30, level: 8 };
    await v2.put('workouts', {
      ...workout('a', '2026-11-01', '18:00', [chest]),
      location: 'Home',
      updatedAt: 5,
      exercises: [
        chest,
        { id: 't', name: 'Rower', type: 'hiit', measure: 'time', sets: [set] },
        { id: 'd', name: 'Ski', type: 'hiit', measure: 'distance', sets: [set] },
      ],
    });
    await v2.put('exerciseNames', {
      key: 'rower',
      name: 'Rower',
      type: 'hiit',
      measure: 'time',
      lastUsed: 5,
      useCount: 1,
    });
    v2.close();

    const updated = await openWeightsDb(name);
    const w = await updated.get('workouts', 'a');
    const at = w?.locationId ?? '';
    expect(await updated.get('locations', at)).toEqual({ id: at, name: 'Home' });
    expect(w?.exercises).toEqual([
      chest,
      {
        id: 't',
        name: 'Rower',
        type: 'hiit',
        measure: 'time',
        sets: [{ startedAt: 1, endedAt: 2, seconds: 30, level: 8 }],
      },
      {
        id: 'd',
        name: 'Ski',
        type: 'hiit',
        measure: 'distance',
        sets: [{ startedAt: 1, endedAt: 2, distance: 30, level: 8 }],
      },
    ]);
    expect(await updated.get('exerciseNames', [at, 'rower'])).toEqual({
      locationId: at,
      key: 'rower',
      name: 'Rower',
      type: 'hiit',
      measure: 'time',
      lastUsed: 5,
      useCount: 1,
    });
    updated.close();
  });

  it('version 4 works out time or distance from version 3 sets, losing nothing', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const v3 = await openDB(name, 3, {
      upgrade(old) {
        const workouts = old.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        old
          .createObjectStore('exerciseNames', { keyPath: 'key' })
          .createIndex('lastUsed', 'lastUsed');
      },
    });
    const at = { startedAt: 1, endedAt: 2, level: 8 };
    const rower = (sets: object[]) => ({ id: 'r', name: 'Rower', type: 'hiit', sets });
    const put = (id: string, date: string, sets: object[]) =>
      v3.put('workouts', {
        ...workout(id, date, '18:00', []),
        updatedAt: 5,
        exercises: [chest, rower(sets)],
      });
    // Put out of order: the cache follows the latest workout by date.
    await put('new', '2026-11-08', [{ ...at, distance: 500 }]);
    await put('old', '2026-11-01', [
      { ...at, seconds: 30, distance: 120 },
      { ...at, distance: 9 },
    ]);
    const cached = { key: 'rower', name: 'Rower', type: 'hiit', lastUsed: 5, useCount: 2 };
    await v3.put('exerciseNames', cached);
    v3.close();

    const updated = await openWeightsDb(name);
    expect((await updated.get('workouts', 'new'))?.exercises).toEqual([
      chest,
      { ...rower([{ ...at, distance: 500 }]), measure: 'distance' },
    ]);
    expect((await updated.get('workouts', 'old'))?.exercises[1]).toEqual({
      ...rower([
        { ...at, seconds: 30, distance: 120 },
        { ...at, distance: 9 },
      ]),
      measure: 'time',
    });
    expect((await updated.get('workouts', 'new'))?.updatedAt).toBe(5);
    expect(await updated.get('exerciseNames', ['', 'rower'])).toMatchObject({ useCount: 2 });
    updated.close();
  });
});

describe('version 5 update', () => {
  it('turns location names into locations with ids, and gives them their exercises', async () => {
    const name = `test-${crypto.randomUUID()}`;
    const v4 = await openDB(name, 4, {
      upgrade(old) {
        const workouts = old.createObjectStore('workouts', { keyPath: 'id' });
        workouts.createIndex('order', ['date', 'startTime', 'id']);
        old
          .createObjectStore('exerciseNames', { keyPath: 'key' })
          .createIndex('lastUsed', 'lastUsed');
      },
    });
    const put = (id: string, date: string, exercises: Exercise[], location?: string) =>
      v4.put('workouts', {
        ...workout(id, date, '18:00', exercises),
        endTime: '19:00',
        updatedAt: 5,
        ...(location ? { location } : {}),
      });
    await put('new', '2026-11-08', [chest], 'Centennial CC');
    await put('old', '2026-11-01', [step], 'centennial  cc');
    await put('home', '2026-11-05', [chest], 'Home');
    await put('none', '2026-11-09', [step]);
    v4.close();

    const updated = await openWeightsDb(name);
    const found = await updated.getAll('locations');
    expect(found.map((l) => l.name).sort()).toEqual(['Centennial CC', 'Home']);
    const idOf = (n: string) => found.find((l) => l.name === n)?.id ?? '';
    expect(await updated.get('workouts', 'new')).toEqual({
      ...workout('new', '2026-11-08', '18:00', [chest]),
      endTime: '19:00',
      updatedAt: 5,
      locationId: idOf('Centennial CC'),
    });
    expect((await updated.get('workouts', 'old'))?.locationId).toBe(idOf('Centennial CC'));
    expect(await updated.get('workouts', 'none')).not.toHaveProperty('locationId');
    const names = async (id: string) => (await listNames(updated, id)).map((n) => n.name).sort();
    expect(await names(idOf('Centennial CC'))).toEqual(['Chest press', 'Step machine']);
    expect(await names(idOf('Home'))).toEqual(['Chest press']);
    expect(await names('')).toEqual(['Step machine']);
    updated.close();
  });
});
