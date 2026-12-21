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
 * When the latest set of any other exercise that ended by `before` ended: the rest before
 * an exercise's first set. Exercises can be done in any order, or alternated (supersets),
 * so this looks at every exercise rather than the one listed before. Cardio has no
 * timestamps, so it doesn't count.
 */
export function lastEndBefore(
  exercises: readonly ({ id: string } & (
    { type: 'weights' | 'hiit'; sets: readonly Timed[] } | { type: 'cardio' }
  ))[],
  exerciseId: string,
  before: number,
): number | undefined {
  let last: number | undefined;
  for (const e of exercises) {
    if (e.id === exerciseId || e.type === 'cardio') continue;
    for (const s of e.sets) {
      if (
        s.endedAt !== undefined &&
        s.endedAt <= before &&
        (last === undefined || s.endedAt > last)
      ) {
        last = s.endedAt;
      }
    }
  }
  return last;
}

/** The rest timer stops showing this long after the last set (the user has moved on). */
export const REST_TIMER_MAX_MS = 60 * 60 * 1000;

/**
 * When the rest timer on an exercise's Start set began: the end of its own latest set, if
 * the exercise is in progress (open, with a finished latest set). Each exercise in
 * progress has its own, so alternated exercises (supersets) each show their rest. None
 * for an exercise not started yet, a closed one, or one with a set being entered.
 */
export function restTimerSince(e: {
  closed?: boolean;
  sets: readonly (Timed & { done?: boolean })[];
}): number | undefined {
  const latest = e.sets[e.sets.length - 1];
  return !e.closed && latest?.done ? latest.endedAt : undefined;
}
