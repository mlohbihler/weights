import { formatDuration } from './parse';

/** Works on both saved sets and draft sets (whose end may not be recorded yet). */
interface Timed {
  startedAt: number;
  endedAt?: number;
}

export interface SetTiming {
  /** Start set → first entry. Undefined until the end is recorded. */
  durationMs?: number;
  /**
   * Previous set's end → this set's start. For the first set of an exercise, the previous
   * set is the last one of an earlier exercise (`before` in setTimings), if any.
   */
  restMs?: number;
}

/**
 * Duration and rest for each set of one exercise, in order. `before` is when the last set
 * of the previous exercise ended (see previousExerciseEnd), for the first set's rest. A
 * value that comes out negative (clock changes, or sets entered out of order) is left
 * undefined rather than shown as nonsense.
 */
export function setTimings(sets: readonly Timed[], before?: number): SetTiming[] {
  return sets.map((set, i) => {
    const timing: SetTiming = {};
    if (set.endedAt !== undefined && set.endedAt >= set.startedAt) {
      timing.durationMs = set.endedAt - set.startedAt;
    }
    const prevEnd = i === 0 ? before : sets[i - 1]?.endedAt;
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

/**
 * When the last set of the exercise before `exerciseId` ended: the nearest earlier weights
 * exercise with an ended set. Cardio has no timestamps, so it is skipped over.
 */
export function previousExerciseEnd(
  exercises: readonly ({ id: string } & (
    { type: 'weights'; sets: readonly Timed[] } | { type: 'cardio' }
  ))[],
  exerciseId: string,
): number | undefined {
  const index = exercises.findIndex((e) => e.id === exerciseId);
  for (let i = index - 1; i >= 0; i--) {
    const e = exercises[i];
    if (e?.type !== 'weights') continue;
    const ends = e.sets.map((s) => s.endedAt).filter((t): t is number => t !== undefined);
    if (ends.length > 0) return ends[ends.length - 1];
  }
  return undefined;
}
