import { describe, expect, it } from 'vitest';
import { filterNames, splitMatch } from '../../src/model/filterNames';
import type { ExerciseName } from '../../src/model/types';

const n = (name: string): ExerciseName => ({
  locationId: '',
  key: name.toLowerCase(),
  name,
  type: 'weights',
  unit: 'kg',
  lastUsed: 0,
  useCount: 1,
});

// Most recent first.
const names = [
  'Shoulder press',
  'Chest press',
  'Leg press',
  'Lat pulldown',
  'Seated row',
  'Squat',
].map(n);

describe('filterNames', () => {
  it('lists the most recent names for an empty query', () => {
    expect(filterNames(names, '  ', 3).map((x) => x.name)).toEqual([
      'Shoulder press',
      'Chest press',
      'Leg press',
    ]);
  });

  it('puts prefix matches first, each group in recency order', () => {
    expect(filterNames(names, 's').map((x) => x.name)).toEqual([
      'Shoulder press',
      'Seated row',
      'Squat',
      'Chest press',
      'Leg press',
    ]);
  });

  it('matches inside names, ignoring case and extra spaces', () => {
    expect(filterNames(names, ' PRESS ').map((x) => x.name)).toEqual([
      'Shoulder press',
      'Chest press',
      'Leg press',
    ]);
    expect(filterNames(names, 'chest  press').map((x) => x.name)).toEqual(['Chest press']);
  });

  it('returns nothing when nothing matches', () => {
    expect(filterNames(names, 'deadlift')).toEqual([]);
  });
});

describe('splitMatch', () => {
  it('splits around the first match', () => {
    expect(splitMatch('Chest press', 'PRESS')).toEqual(['Chest ', 'press', '']);
    expect(splitMatch('Squat', 'x')).toEqual(['Squat', '', '']);
    expect(splitMatch('Squat', '')).toEqual(['Squat', '', '']);
  });
});
