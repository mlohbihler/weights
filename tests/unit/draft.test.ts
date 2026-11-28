import { describe, expect, it } from 'vitest';
import { copyExercisesFrom, newWorkoutDraft } from '../../src/model/draft';
import type { WorkoutData } from '../../src/model/types';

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
      },
      {
        id: expect.any(String),
        name: 'Step machine',
        type: 'cardio',
        metric: 'level',
        intervals: [{ id: expect.any(String), duration: '', value: '' }],
        planned: true,
      },
      {
        id: expect.any(String),
        name: 'Curl',
        type: 'weights',
        unit: 'lb',
        sets: [],
        planned: true,
      },
    ]);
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
