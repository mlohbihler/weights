import { describe, expect, it } from 'vitest';
import type { WorkoutDraft } from '../../src/model/draft';
import { newSet, newWeightExercise } from '../../src/model/draft';
import {
  nameKey,
  normalizeName,
  samePersisted,
  stampCompletedSets,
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
          { id: 's1', at: 1000, segments: [{ id: 'g1', reps: '12', weight: '120' }] },
          {
            id: 's2',
            at: 2000,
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
            { at: 1000, segments: [{ reps: 12, weight: 120 }] },
            {
              at: 2000,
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
    weights.sets.push({ id: 's3', segments: [{ id: 'g5', reps: '', weight: '100' }] });
    cardio.intervals.push({ id: 'i3', duration: '1:', value: '12' });

    const w = toPersistable(d);
    const [pw, pc] = w?.exercises ?? [];
    expect(pw?.type === 'weights' && pw.sets).toHaveLength(2);
    expect(pw?.type === 'weights' && pw.sets[1]?.segments).toHaveLength(2);
    expect(pc?.type === 'cardio' && pc.intervals).toHaveLength(2);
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

describe('toDraft', () => {
  it('round-trips through toPersistable', () => {
    const data = toPersistable({ ...exampleDraft(), endTime: '19:05', endedAt: 1000 });
    if (!data) throw new Error('fixture');
    const draft = toDraft(data);
    expect(draft.exercises[1]?.type === 'cardio' && draft.exercises[1].intervals[0]?.duration).toBe(
      '1:30',
    );
    expect(samePersisted(toPersistable(draft), data)).toBe(true);
  });
});

describe('samePersisted', () => {
  it('detects changes', () => {
    const a = toPersistable(exampleDraft());
    const changed = exampleDraft();
    const first = changed.exercises[0];
    if (first?.type !== 'weights') throw new Error('fixture');
    first.sets.push(newSet(first.sets[0]));
    expect(samePersisted(a, toPersistable(exampleDraft()))).toBe(true);
    expect(samePersisted(a, toPersistable(changed))).toBe(true); // new set not stamped yet
    expect(samePersisted(a, toPersistable(stampCompletedSets(changed, 3000)))).toBe(false);
    expect(samePersisted(null, null)).toBe(true);
  });
});

describe('newSet', () => {
  it('pre-fills from the previous set with fresh ids', () => {
    const prev = { id: 's', segments: [{ id: 'g', reps: '8', weight: '120' }] };
    const next = newSet(prev);
    expect(next.segments).toMatchObject([{ reps: '8', weight: '120' }]);
    expect(next.id).not.toBe('s');
    expect(next.segments[0]?.id).not.toBe('g');
  });

  it('starts with one empty segment when there is no previous set', () => {
    expect(newSet().segments).toMatchObject([{ reps: '', weight: '' }]);
  });
});

describe('stampCompletedSets', () => {
  function oneSet(reps: string, weight: string, at?: number): WorkoutDraft {
    const d = exampleDraft();
    d.exercises = [
      {
        id: 'e',
        name: 'Squat',
        type: 'weights',
        unit: 'kg',
        sets: [
          { id: 's', ...(at === undefined ? {} : { at }), segments: [{ id: 'g', reps, weight }] },
        ],
      },
    ];
    return d;
  }
  const setOf = (d: WorkoutDraft) => {
    const e = d.exercises[0];
    if (e?.type !== 'weights') throw new Error('fixture');
    return e.sets[0];
  };

  it('stamps a set when it first becomes complete', () => {
    const stamped = stampCompletedSets(oneSet('8', '100'), 5000);
    expect(setOf(stamped)?.at).toBe(5000);
    expect(toPersistable(stamped)?.exercises[0]).toMatchObject({
      sets: [{ at: 5000, segments: [{ reps: 8, weight: 100 }] }],
    });
  });

  it('leaves incomplete sets unstamped, and they are not saved', () => {
    const d = oneSet('8', '');
    const result = stampCompletedSets(d, 5000);
    expect(result).toBe(d);
    expect(toPersistable(result)?.exercises[0]).toMatchObject({ sets: [] });
  });

  it('keeps the first timestamp on later edits', () => {
    const d = oneSet('10', '100', 1000);
    expect(stampCompletedSets(d, 9000)).toBe(d);
    expect(setOf(d)?.at).toBe(1000);
  });

  it('stamps a pre-filled new set as soon as it is added', () => {
    const d = exampleDraft();
    const first = d.exercises[0];
    if (first?.type !== 'weights') throw new Error('fixture');
    first.sets.push(newSet(first.sets[1]));
    const stamped = stampCompletedSets(d, 7000);
    const sets = stamped.exercises[0]?.type === 'weights' ? stamped.exercises[0].sets : [];
    expect(sets.map((s) => s.at)).toEqual([1000, 2000, 7000]);
  });

  it('does not copy the timestamp into a pre-filled set', () => {
    expect(newSet({ id: 's', at: 1000, segments: [] })).not.toHaveProperty('at');
  });

  it('keeps timestamps through toDraft', () => {
    const data = toPersistable(exampleDraft());
    if (!data) throw new Error('fixture');
    const sets = toDraft(data).exercises[0];
    expect(sets?.type === 'weights' && sets.sets.map((s) => s.at)).toEqual([1000, 2000]);
  });
});
