import { describe, expect, it } from 'vitest';
import type { WorkoutDraft } from '../../src/model/draft';
import {
  RESUME_WINDOW_MS,
  canResume,
  endWorkout,
  resumeRemainingMs,
  resumeWorkout,
} from '../../src/model/endWindow';

const draft = (): WorkoutDraft => ({
  id: 'w',
  date: '2026-11-27',
  startTime: '18:00',
  endTime: '',
  exercises: [],
});

describe('end / resume window', () => {
  const endAt = new Date(2026, 10, 27, 19, 5, 30);
  const t0 = endAt.getTime();

  it('End records the local end time and timestamp', () => {
    expect(endWorkout(draft(), endAt)).toMatchObject({ endTime: '19:05', endedAt: t0 });
  });

  it('allows Resume for 10 minutes', () => {
    const ended = endWorkout(draft(), endAt);
    expect(resumeRemainingMs(ended, t0)).toBe(RESUME_WINDOW_MS);
    expect(canResume(ended, t0 + RESUME_WINDOW_MS - 1)).toBe(true);
    expect(canResume(ended, t0 + RESUME_WINDOW_MS)).toBe(false);
  });

  it('Resume clears the end inside the window', () => {
    const resumed = resumeWorkout(endWorkout(draft(), endAt), t0 + 60_000);
    expect(resumed.endTime).toBe('');
    expect(resumed).not.toHaveProperty('endedAt');
  });

  it('Resume does nothing after the window', () => {
    const ended = endWorkout(draft(), endAt);
    expect(resumeWorkout(ended, t0 + RESUME_WINDOW_MS + 1)).toBe(ended);
  });

  it('is not resumable if never ended', () => {
    expect(canResume(draft(), t0)).toBe(false);
  });

  it('a clock moved backwards cannot extend the window', () => {
    const ended = endWorkout(draft(), endAt);
    expect(resumeRemainingMs(ended, t0 - 3_600_000)).toBe(RESUME_WINDOW_MS);
  });
});
