import { describe, expect, it } from 'vitest';
import { copyExercisesFrom, newWorkoutDraft } from '../../src/model/draft';
import type { Exercise, WorkoutData } from '../../src/model/types';

const last: Pick<WorkoutData, 'date' | 'exercises'> = {
  date: '2026-11-25',
  exercises: [
    {
      id: 'a',
      name: 'Lat pulldown',
      type: 'weights',
      unit: 'kg',
      sets: [{ startedAt: 1, endedAt: 2, segments: [{ reps: 10, weight: 70 }] }],
    },
    {
      id: 'b',
      name: 'Step machine',
      type: 'cardio',
      metric: 'level',
      intervals: [{ seconds: 120, value: 8 }],
    },
    { id: 'c', name: 'Curl', type: 'weights', unit: 'lb', sets: [] },
  ],
};

describe('copyExercisesFrom', () => {
  it("starts at the last workout's location, if it had one", () => {
    const blank = newWorkoutDraft(new Date(2026, 10, 28, 9, 30));
    expect(copyExercisesFrom(blank, { ...last, location: 'Home' }).location).toBe('Home');
    expect(copyExercisesFrom(blank, last)).not.toHaveProperty('location');
  });

  it("starts a new workout with the last one's exercises, in order, without their entries", () => {
    const blank = newWorkoutDraft(new Date(2026, 10, 28, 9, 30));
    const d = copyExercisesFrom(blank, last);
    expect(d).toMatchObject({ id: blank.id, date: '2026-11-28', startTime: '09:30' });
    expect(d.copiedFrom).toBe('2026-11-25');
    // Type and unit are not marked as chosen, so renaming a copy picks up the new name's.
    expect(d.exercises).toEqual([
      {
        id: expect.any(String),
        name: 'Lat pulldown',
        type: 'weights',
        unit: 'kg',
        sets: [],
        planned: true,
        closed: true,
      },
      {
        id: expect.any(String),
        name: 'Step machine',
        type: 'cardio',
        metric: 'level',
        intervals: [{ id: expect.any(String), duration: '', value: '' }],
        planned: true,
        closed: true,
      },
      {
        id: expect.any(String),
        name: 'Curl',
        type: 'weights',
        unit: 'lb',
        sets: [],
        planned: true,
        closed: true,
      },
    ]);
  });

  it('orders them by when they were started; cardio and skipped ones keep their places', () => {
    const lift = (name: string, ...starts: number[]): Exercise => ({
      id: name,
      name,
      type: 'weights',
      unit: 'kg',
      sets: starts.map((startedAt) => ({
        startedAt,
        endedAt: startedAt + 1,
        segments: [{ reps: 8, weight: 50 }],
      })),
    });
    const warmUp: Exercise = {
      id: 'c',
      name: 'Bike',
      type: 'cardio',
      metric: 'level',
      intervals: [{ seconds: 300, value: 5 }],
    };
    const d = copyExercisesFrom(newWorkoutDraft(new Date()), {
      date: '2026-11-25',
      // Squat and Row alternated (a superset); Press was done first.
      exercises: [
        warmUp,
        lift('Row', 40, 60),
        lift('Skipped'),
        lift('Squat', 30, 50),
        lift('Press', 10),
      ],
    });
    expect(d.exercises.map((e) => e.name)).toEqual(['Bike', 'Press', 'Skipped', 'Squat', 'Row']);
  });

  it('copies an exercise that appears twice only once', () => {
    const d = copyExercisesFrom(newWorkoutDraft(new Date()), {
      date: last.date,
      exercises: [
        ...last.exercises,
        { id: 'z', name: 'curl', type: 'weights', unit: 'kg', sets: [] },
      ],
    });
    expect(d.exercises.map((e) => e.name)).toEqual(['Lat pulldown', 'Step machine', 'Curl']);
  });

  it('gives the copies ids of their own', () => {
    const ids = copyExercisesFrom(newWorkoutDraft(new Date()), last).exercises.map((e) => e.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('a');
  });

  it('leaves the draft alone without a last workout, or with an empty one', () => {
    const blank = newWorkoutDraft(new Date());
    expect(copyExercisesFrom(blank, undefined)).toBe(blank);
    expect(copyExercisesFrom(blank, { date: '2026-11-25', exercises: [] })).toBe(blank);
  });
});
