import type { WorkoutDraft } from './draft';
import { localTime } from './time';

/** How long after pressing End the workout can be resumed. */
export const RESUME_WINDOW_MS = 10 * 60 * 1000;

type Ended = Pick<WorkoutDraft, 'endedAt'>;

/**
 * Milliseconds left in which Resume is allowed (0 when not allowed). Worked out from the
 * stored endedAt so it survives reloads. Clamped so a clock moved backwards can't extend it.
 */
export function resumeRemainingMs(w: Ended, now: number): number {
  if (w.endedAt === undefined) return 0;
  const remaining = w.endedAt + RESUME_WINDOW_MS - now;
  return Math.min(Math.max(remaining, 0), RESUME_WINDOW_MS);
}

export function canResume(w: Ended, now: number): boolean {
  return resumeRemainingMs(w, now) > 0;
}

/** Marks the workout ended at `now`. */
export function endWorkout(d: WorkoutDraft, now: Date): WorkoutDraft {
  return { ...d, endTime: localTime(now), endedAt: now.getTime() };
}

/** Undoes End while the window is open; otherwise returns the draft unchanged. */
export function resumeWorkout(d: WorkoutDraft, now: number): WorkoutDraft {
  if (!canResume(d, now)) return d;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { endedAt, ...rest } = d;
  return { ...rest, endTime: '' };
}
