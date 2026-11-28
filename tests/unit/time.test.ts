import { describe, expect, it } from 'vitest';
import {
  elapsedMinutes,
  formatElapsed,
  isValidDate,
  isValidTime,
  localDate,
  localTime,
} from '../../src/model/time';

describe('localDate / localTime', () => {
  it('formats in local time with zero padding', () => {
    const d = new Date(2026, 0, 5, 7, 3); // 5 Jan 2026 07:03 local
    expect(localDate(d)).toBe('2026-01-05');
    expect(localTime(d)).toBe('07:03');
  });
});

describe('isValidDate', () => {
  it.each(['2026-11-27', '2024-02-29'])('accepts %s', (s) => expect(isValidDate(s)).toBe(true));
  it.each(['', '2026-13-01', '2025-02-29', '2026-1-5', '27/11/2026'])('rejects %j', (s) =>
    expect(isValidDate(s)).toBe(false),
  );
});

describe('isValidTime', () => {
  it.each(['00:00', '09:30', '23:59'])('accepts %s', (s) => expect(isValidTime(s)).toBe(true));
  it.each([undefined, '', '24:00', '9:30', '12:60', '12:3'])('rejects %j', (s) =>
    expect(isValidTime(s)).toBe(false),
  );
});

describe('elapsedMinutes / formatElapsed', () => {
  it('measures within a day', () => {
    expect(elapsedMinutes('10:05', '11:12')).toBe(67);
    expect(formatElapsed(67)).toBe('1h 07m');
  });

  it('treats an end before the start as the next day', () => {
    expect(elapsedMinutes('23:30', '00:15')).toBe(45);
    expect(formatElapsed(45)).toBe('45m');
  });
});
