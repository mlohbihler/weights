import { formatDuration } from './parse';

/** Works on both saved sets and draft sets (whose end may not be recorded yet). */
interface Timed {
  startedAt: number;
  endedAt?: number;
}

export interface SetTiming {
  /** Start set → first entry. Undefined until the end is recorded. */
  durationMs?: number;
  /** Previous set's end → this set's start. Undefined for the first set of an exercise. */
  restMs?: number;
}

/**
 * Duration and rest for each set of one exercise, in order. A value that comes out
 * negative (clock changes, or sets entered out of order) is left undefined rather
 * than shown as nonsense.
 */
export function setTimings(sets: readonly Timed[]): SetTiming[] {
  return sets.map((set, i) => {
    const timing: SetTiming = {};
    if (set.endedAt !== undefined && set.endedAt >= set.startedAt) {
      timing.durationMs = set.endedAt - set.startedAt;
    }
    const prevEnd = sets[i - 1]?.endedAt;
    if (prevEnd !== undefined && set.startedAt >= prevEnd) {
      timing.restMs = set.startedAt - prevEnd;
    }
    return timing;
  });
}

/** 105_400 → "1:45" (rounded to the second). */
export function formatMs(ms: number): string {
  return formatDuration(Math.round(ms / 1000));
}
