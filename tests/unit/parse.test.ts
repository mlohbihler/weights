import { describe, expect, it } from 'vitest';
import { formatDuration, parseAmount, parseDuration, parseReps } from '../../src/model/parse';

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
    ['90', 90],
    ['1:30', 90],
    ['0:45', 45],
    ['12:05', 725],
    ['90:00', 5400],
    ['1:02:03', 3723],
    ['1.30', 90],
    ['12.05', 725],
    ['1.02.03', 3723],
  ])('parses %j', (input, expected) => expect(parseDuration(input)).toBe(expected));

  it.each(['', '0', '0:00', '1:60', '1:5', '1:60:00', 'a:bc', '1:30:', '1.5', '1.60'])(
    'rejects %j',
    (input) => expect(parseDuration(input)).toBeNull(),
  );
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
