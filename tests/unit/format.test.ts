import { describe, expect, it } from 'vitest';
import {
  formatDay,
  formatMonth,
  formatTimeRange,
  groupByMonth,
  summarizeWorkout,
} from '../../src/model/format';
import type { Workout } from '../../src/model/types';
import { parseRoute } from '../../src/router';

const w = (id: string, date: string): Workout => ({
  id,
  date,
  startTime: '18:00',
  exercises: [],
  updatedAt: 0,
});

describe('formatting', () => {
  it('formats days and months', () => {
    expect(formatDay('2026-11-27', 'en-GB')).toBe('Fri 27 Nov');
    expect(formatMonth('2026-11-27', 'en-GB')).toBe('November 2026');
  });

  it('formats time ranges', () => {
    expect(formatTimeRange({ startTime: '18:00' })).toBe('18:00');
    expect(formatTimeRange({ startTime: '18:00', endTime: '19:12' })).toBe('18:00–19:12 · 1h 12m');
  });

  it('summarises a workout in one line', () => {
    expect(
      summarizeWorkout({
        exercises: [
          {
            id: 'a',
            name: 'Chest press',
            type: 'weights',
            unit: 'kg',
            sets: [1, 2, 3, 4].map(() => ({
              startedAt: 0,
              endedAt: 1,
              segments: [{ reps: 8, weight: 100 }],
            })),
          },
          {
            id: 'b',
            name: 'Step machine',
            type: 'cardio',
            metric: 'level',
            intervals: [
              { seconds: 90, value: 10 },
              { seconds: 210, value: 11 },
            ],
          },
          { id: 'c', name: 'Squat', type: 'weights', unit: 'kg', sets: [] },
        ],
      }),
    ).toBe('Chest press 4×, Step machine 5:00, Squat');
  });

  it('groups consecutive months', () => {
    const groups = groupByMonth([
      w('a', '2026-11-27'),
      w('b', '2026-11-02'),
      w('c', '2026-10-30'),
      w('d', '2025-11-15'),
    ]);
    expect(groups.map((g) => [g.key, g.workouts.map((x) => x.id)])).toEqual([
      ['2026-11', ['a', 'b']],
      ['2026-10', ['c']],
      ['2025-11', ['d']],
    ]);
  });
});

describe('parseRoute', () => {
  it.each([
    ['', { name: 'history' }],
    ['#/', { name: 'history' }],
    ['#/workout/new', { name: 'newWorkout' }],
    ['#/workout/3f2c-ab', { name: 'workout', id: '3f2c-ab' }],
    ['#/settings', { name: 'settings' }],
    ['#/settings/x', { name: 'notFound' }],
    ['#/nope', { name: 'notFound' }],
  ])('%j', (hash, expected) => expect(parseRoute(hash)).toEqual(expected));
});
