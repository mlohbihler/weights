import { describe, expect, it } from 'vitest';
import {
  formatDuration,
  parseAmount,
  parseDuration,
  parseHiitDistance,
  parseHiitEffort,
  parseHiitTime,
  parseReps,
} from '../../src/model/parse';

describe('HIIT amounts', () => {
  it.each([
    ['30', 30],
    ['5', 5],
    ['130', 130],
    ['600', 600],
    ['2:10', 130],
    ['0.45', 45],
  ])('reads the time %j (plain digits are always seconds)', (input, expected) =>
    expect(parseHiitTime(input)).toBe(expected),
  );

  it.each(['', '0', '1:75', 'abc'])('rejects the time %j', (input) =>
    expect(parseHiitTime(input)).toBeNull(),
  );

  it('reads a distance (no unit), more than 0', () => {
    expect(parseHiitDistance('500')).toBe(500);
    expect(parseHiitDistance('0.5')).toBe(0.5);
    expect(parseHiitDistance('0')).toBeNull();
  });

  it('a set needs a valid time, distance or both', () => {
    expect(parseHiitEffort('30', '120')).toEqual({ seconds: 30, distance: 120 });
    expect(parseHiitEffort('30', '')).toEqual({ seconds: 30 });
    expect(parseHiitEffort(' ', '120')).toEqual({ distance: 120 });
    expect(parseHiitEffort('', '')).toBeNull();
    expect(parseHiitEffort('30', 'abc')).toBeNull(); // one filled in wrong
    expect(parseHiitEffort('1:75', '120')).toBeNull();
  });
});

describe('parseReps', () => {
  it.each([
    ['12', 12],
    [' 8 ', 8],
  ])('parses %j', (input, expected) => expect(parseReps(input)).toBe(expected));

  it.each(['', '0', '-3', '2.5', 'abc', '1e2'])('rejects %j', (input) =>
    expect(parseReps(input)).toBeNull(),
  );
});

describe('parseAmount', () => {
  it.each([
    ['120', 120],
    ['0', 0],
    ['52.5', 52.5],
    ['52,5', 52.5],
    ['.5', 0.5],
    ['10.', 10],
  ])('parses %j', (input, expected) => expect(parseAmount(input)).toBe(expected));

  it.each(['', ' ', '-5', 'x', '1.2.3', '1e3'])('rejects %j', (input) =>
    expect(parseAmount(input)).toBeNull(),
  );
});

describe('parseDuration', () => {
  it.each([
    // Digits only: 1–2 are minutes; more are read from the right as [h][mm]ss.
    ['5', 300],
    ['45', 2700],
    ['90', 5400],
    ['500', 300],
    ['130', 90],
    ['045', 45],
    ['1230', 750],
    ['10000', 3600],
    ['10203', 3723],
    ['1:30', 90],
    ['0:45', 45],
    ['12:05', 725],
    ['90:00', 5400],
    ['1:02:03', 3723],
    ['1.30', 90],
    ['12.05', 725],
    ['1.02.03', 3723],
    ['1,30', 90],
  ])('parses %j', (input, expected) => expect(parseDuration(input)).toBe(expected));

  it.each([
    '',
    '0',
    '00',
    '000',
    '0:00',
    '1:60',
    '1:5',
    '1:60:00',
    'a:bc',
    '1:30:',
    '1:',
    '1.5',
    '1.60',
    '190',
    '16000',
    '1234567',
  ])('rejects %j', (input) => expect(parseDuration(input)).toBeNull());
});

describe('formatDuration', () => {
  it.each([
    [90, '1:30'],
    [45, '0:45'],
    [600, '10:00'],
    [3723, '1:02:03'],
  ])('formats %d', (input, expected) => expect(formatDuration(input)).toBe(expected));

  it('round-trips with parseDuration', () => {
    for (const s of [1, 59, 60, 61, 3599, 3600, 7322]) {
      expect(parseDuration(formatDuration(s))).toBe(s);
    }
  });
});
