import { describe, expect, it } from 'vitest';
import type { WorkoutDraft } from '../../src/model/draft';
import {
  copyExercisesFrom,
  newWeightExercise,
  newWorkoutDraft,
  startSet,
} from '../../src/model/draft';
import { addExercise, addSet, editInterval } from '../../src/model/edit';
import {
  nameKey,
  normalizeName,
  samePersisted,
  toDraft,
  toPersistable,
} from '../../src/model/validate';

/** The README's example workout, as the editor would hold it. */
function exampleDraft(): WorkoutDraft {
  return {
    id: 'w1',
    date: '2026-11-27',
    startTime: '18:00',
    endTime: '',
    exercises: [
      {
        id: 'e1',
        name: ' Chest  press ',
        type: 'weights',
        unit: 'kg',
        sets: [
          {
            id: 's1',
            startedAt: 1000,
            endedAt: 1050,
            segments: [{ id: 'g1', reps: '12', weight: '120' }],
          },
          {
            id: 's2',
            startedAt: 2000,
            endedAt: 2060,
            segments: [
              { id: 'g2', reps: '8', weight: '120' },
              { id: 'g3', reps: '4', weight: '110' },
            ],
          },
        ],
      },
      {
        id: 'e2',
        name: 'step machine',
        type: 'cardio',
        metric: 'level',
        intervals: [
          { id: 'i1', duration: '1:30', value: '10' },
          { id: 'i2', duration: '2:30', value: '11' },
        ],
      },
    ],
  };
}

describe('names', () => {
  it('normalises whitespace and keys case-insensitively', () => {
    expect(normalizeName('  Chest   press ')).toBe('Chest press');
    expect(nameKey(' Chest  PRESS')).toBe('chest press');
  });
});

describe('toPersistable', () => {
  it('converts a complete draft', () => {
    expect(toPersistable(exampleDraft())).toEqual({
      id: 'w1',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [
        {
          id: 'e1',
          name: 'Chest press',
          type: 'weights',
          unit: 'kg',
          sets: [
            { startedAt: 1000, endedAt: 1050, segments: [{ reps: 12, weight: 120 }] },
            {
              startedAt: 2000,
              endedAt: 2060,
              segments: [
                { reps: 8, weight: 120 },
                { reps: 4, weight: 110 },
              ],
            },
          ],
        },
        {
          id: 'e2',
          name: 'step machine',
          type: 'cardio',
          metric: 'level',
          intervals: [
            { seconds: 90, value: 10 },
            { seconds: 150, value: 11 },
          ],
        },
      ],
    });
  });

  it('leaves out incomplete segments, empty sets and incomplete intervals', () => {
    const d = exampleDraft();
    const weights = d.exercises[0];
    const cardio = d.exercises[1];
    if (weights?.type !== 'weights' || cardio?.type !== 'cardio') throw new Error('fixture');
    weights.sets[1]?.segments.push({ id: 'g4', reps: '3', weight: '' });
    weights.sets.push({
      id: 's3',
      startedAt: 3000,
      endedAt: 3010,
      segments: [{ id: 'g5', reps: '', weight: '100' }],
    });
    cardio.intervals.push({ id: 'i3', duration: '1:', value: '12' });

    const w = toPersistable(d);
    const [pw, pc] = w?.exercises ?? [];
    expect(pw?.type === 'weights' && pw.sets).toHaveLength(2);
    expect(pw?.type === 'weights' && pw.sets[1]?.segments).toHaveLength(2);
    expect(pc?.type === 'cardio' && pc.intervals).toHaveLength(2);
  });

  it('leaves out a started set with nothing entered yet', () => {
    const d = exampleDraft();
    const weights = d.exercises[0];
    if (weights?.type !== 'weights') throw new Error('fixture');
    weights.sets.push(startSet(3000));
    expect(samePersisted(toPersistable(d), toPersistable(exampleDraft()))).toBe(true);
  });

  it('keeps a named exercise with no complete sets yet', () => {
    const d = exampleDraft();
    d.exercises = [newWeightExercise('lb', 'Squat')];
    expect(toPersistable(d)?.exercises).toEqual([
      { id: d.exercises[0]?.id, name: 'Squat', type: 'weights', unit: 'lb', sets: [] },
    ]);
  });

  it('returns null when nothing is saveable', () => {
    const noName = exampleDraft();
    noName.exercises = [newWeightExercise('kg', '   ')];
    expect(toPersistable(noName)).toBeNull();

    expect(toPersistable({ ...exampleDraft(), exercises: [] })).toBeNull();
    expect(toPersistable({ ...exampleDraft(), date: '2026-02-30' })).toBeNull();
    expect(toPersistable({ ...exampleDraft(), startTime: '' })).toBeNull();
  });

  it('keeps endTime and endedAt only with a valid endTime', () => {
    const ended = toPersistable({ ...exampleDraft(), endTime: '19:05', endedAt: 1000 });
    expect(ended).toMatchObject({ endTime: '19:05', endedAt: 1000 });

    const bad = toPersistable({ ...exampleDraft(), endTime: '19:', endedAt: 1000 });
    expect(bad).not.toHaveProperty('endTime');
    expect(bad).not.toHaveProperty('endedAt');
  });
});

describe('toPersistable allowEmpty', () => {
  it('saves a workout with no exercises only when allowed', () => {
    const d = { ...exampleDraft(), exercises: [] };
    expect(toPersistable(d)).toBeNull();
    expect(toPersistable(d, { allowEmpty: true })).toEqual({
      id: 'w1',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [],
    });
  });

  it('still needs a valid date and start time', () => {
    expect(toPersistable({ ...exampleDraft(), date: '' }, { allowEmpty: true })).toBeNull();
  });
});

describe('toPersistable with exercises copied from the last workout', () => {
  const copied = (): WorkoutDraft =>
    copyExercisesFrom(
      { id: 'w', date: '2026-11-28', startTime: '09:30', endTime: '', exercises: [] },
      {
        date: '2026-11-25',
        exercises: [
          { id: 'a', name: 'Squat', type: 'weights', unit: 'kg', sets: [] },
          { id: 'b', name: 'Bike', type: 'cardio', metric: 'level', intervals: [] },
        ],
      },
    );
  const names = (d: WorkoutDraft) => toPersistable(d)?.exercises.map((e) => e.name);

  it('saves nothing while the copies are untouched, renamed or not', () => {
    const d = copied();
    expect(toPersistable(d)).toBeNull();
    const renamed = { ...d, exercises: d.exercises.map((e) => ({ ...e, name: `${e.name} 2` })) };
    expect(toPersistable(renamed)).toBeNull();
  });

  it('saves all of them once a set is started in one', () => {
    const d = copied();
    const [squat, bike] = d.exercises;
    const started = addSet(d, squat?.id ?? '', startSet(1000, '100'));
    // The started set has no reps yet, so it isn't kept; the copies are.
    expect(toPersistable(started)?.exercises).toEqual([
      { id: squat?.id, name: 'Squat', type: 'weights', unit: 'kg', sets: [] },
      { id: bike?.id, name: 'Bike', type: 'cardio', metric: 'level', intervals: [] },
    ]);
  });

  it('saves all of them once an interval is filled in, or an exercise is added by hand', () => {
    const d = copied();
    const bike = d.exercises[1];
    const intervalId = bike?.type === 'cardio' ? (bike.intervals[0]?.id ?? '') : '';
    expect(names(editInterval(d, bike?.id ?? '', intervalId, 'duration', '5:00'))).toEqual([
      'Squat',
      'Bike',
    ]);
    expect(names(addExercise(d, newWeightExercise('kg', 'Curl')))).toEqual([
      'Squat',
      'Bike',
      'Curl',
    ]);
  });

  it('keeps untouched copies in a workout that is already saved', () => {
    expect(toPersistable(copied(), { allowEmpty: true })?.exercises.map((e) => e.name)).toEqual([
      'Squat',
      'Bike',
    ]);
  });
});

describe('location', () => {
  it('is saved by id, and comes back when loaded', () => {
    const home = { id: 'h', name: 'Home' };
    const saved = toPersistable({ ...exampleDraft(), location: home });
    expect(saved?.locationId).toBe('h');
    expect(saved && toDraft(saved, home).location).toEqual(home);
    // Its record missing: the workout still stays where it is.
    expect(saved && toDraft(saved).location?.id).toBe('h');
    expect(toPersistable(exampleDraft())).not.toHaveProperty('locationId');
    expect(toDraft({ ...exampleData(), exercises: [] }).location).toBeUndefined();
  });
});

const exampleData = () => {
  const data = toPersistable(exampleDraft());
  if (!data) throw new Error('fixture');
  return data;
};

describe('toDraft', () => {
  it('round-trips through toPersistable', () => {
    const data = toPersistable({ ...exampleDraft(), endTime: '19:05', endedAt: 1000 });
    if (!data) throw new Error('fixture');
    const draft = toDraft(data);
    expect(draft.exercises[1]?.type === 'cardio' && draft.exercises[1].intervals[0]?.duration).toBe(
      '1:30',
    );
    expect(samePersisted(toPersistable(draft), data)).toBe(true);
    // Loaded exercises keep their type and unit: defaults must not change them.
    expect(draft.exercises.map((e) => e.typeChosen)).toEqual([true, true]);
    expect(draft.exercises[0]?.type === 'weights' && draft.exercises[0].unitChosen).toBe(true);
    const sets = draft.exercises[0]?.type === 'weights' ? draft.exercises[0].sets : [];
    expect(sets.map((x) => [x.startedAt, x.endedAt])).toEqual([
      [1000, 1050],
      [2000, 2060],
    ]);
  });
});

describe('samePersisted', () => {
  it('detects changes', () => {
    const a = toPersistable(exampleDraft());
    const changed = exampleDraft();
    const first = changed.exercises[0];
    if (first?.type !== 'weights') throw new Error('fixture');
    first.sets[0] = {
      ...first.sets[0],
      id: 's1',
      startedAt: 1000,
      endedAt: 1050,
      segments: [{ id: 'g1', reps: '11', weight: '120' }],
    };
    expect(samePersisted(a, toPersistable(exampleDraft()))).toBe(true);
    expect(samePersisted(a, toPersistable(changed))).toBe(false);
    expect(samePersisted(null, null)).toBe(true);
  });
});

describe('HIIT', () => {
  const draft = (): WorkoutDraft => ({
    id: 'w',
    date: '2026-12-21',
    startTime: '18:00',
    endTime: '',
    exercises: [
      {
        id: 'h',
        name: 'Rower',
        type: 'hiit',
        measure: 'time',
        sets: [
          {
            id: 's1',
            startedAt: 1,
            endedAt: 2,
            segments: [{ id: 'g1', reps: '30', distance: '120', weight: '8' }],
          },
          {
            id: 's2',
            startedAt: 3,
            endedAt: 4,
            segments: [{ id: 'g2', reps: '', distance: '100', weight: '8' }],
          },
          // Not saved: neither a time nor a distance yet.
          { id: 's3', startedAt: 5, segments: [{ id: 'g3', reps: '', weight: '8' }] },
        ],
      },
    ],
  });

  it('saves complete sets at a level and loads them back, keeping a time and a distance', () => {
    const saved = toPersistable(draft());
    expect(saved?.exercises).toEqual([
      {
        id: 'h',
        name: 'Rower',
        type: 'hiit',
        measure: 'time',
        sets: [
          { startedAt: 1, endedAt: 2, seconds: 30, distance: 120, level: 8 },
          { startedAt: 3, endedAt: 4, distance: 100, level: 8 },
        ],
      },
    ]);
    if (!saved) throw new Error('not saved');
    const loaded = toDraft(saved).exercises[0];
    expect(loaded).toMatchObject({ type: 'hiit', measure: 'time', closed: true });
    const segments = loaded?.type === 'hiit' ? loaded.sets.map((s) => s.segments[0]) : [];
    expect(segments).toMatchObject([
      { reps: '0:30', distance: '120', weight: '8' },
      { reps: '', distance: '100', weight: '8' },
    ]);
  });

  it('copies into a new workout with no sets', () => {
    const saved = toPersistable(draft());
    const copy = copyExercisesFrom(newWorkoutDraft(new Date()), saved ?? undefined).exercises[0];
    expect(copy).toMatchObject({ type: 'hiit', measure: 'time', sets: [], planned: true });
  });
});
