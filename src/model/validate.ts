import type {
  CardioExerciseDraft,
  ExerciseDraft,
  IntervalDraft,
  SegmentDraft,
  SetDraft,
  WeightExerciseDraft,
  WorkoutDraft,
} from './draft';
import { newId } from './draft';
import { formatDuration, parseAmount, parseDuration, parseReps } from './parse';
import { isValidDate, isValidTime } from './time';
import type { Exercise, Interval, Segment, WeightSet, WorkoutData } from './types';

/** Trims and collapses inner whitespace: "  Chest   press " → "Chest press". */
export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Case-insensitive key used to match exercise names. */
export function nameKey(name: string): string {
  return normalizeName(name).toLowerCase();
}

function persistSegment(s: SegmentDraft): Segment | null {
  const reps = parseReps(s.reps);
  const weight = parseAmount(s.weight);
  return reps === null || weight === null ? null : { reps, weight };
}

function persistInterval(i: IntervalDraft): Interval | null {
  const seconds = parseDuration(i.duration);
  const value = parseAmount(i.value);
  return seconds === null || value === null ? null : { seconds, value };
}

const notNull = <T>(x: T | null): x is T => x !== null;

function persistExercise(e: ExerciseDraft): Exercise | null {
  const name = normalizeName(e.name);
  if (!name) return null;
  if (e.type === 'weights') {
    const sets = e.sets
      .map((set): WeightSet | null => {
        const segments = set.segments.map(persistSegment).filter(notNull);
        return set.at === undefined || segments.length === 0 ? null : { at: set.at, segments };
      })
      .filter(notNull);
    return { id: e.id, name, type: 'weights', unit: e.unit, sets };
  }
  const intervals = e.intervals.map(persistInterval).filter(notNull);
  return { id: e.id, name, type: 'cardio', metric: e.metric, intervals };
}

const setIsComplete = (set: SetDraft) => set.segments.some((s) => persistSegment(s) !== null);

/**
 * Gives every set that has at least one complete segment, and no timestamp yet, the
 * timestamp `now`. A set keeps its first timestamp even if it is edited or emptied later.
 * A set added pre-filled from the previous one is complete at once, so it is stamped
 * when it is added. Returns the same draft object when nothing needed stamping, so
 * callers can cheaply tell whether anything changed.
 *
 * The autosave pipeline runs this before toPersistable.
 */
export function stampCompletedSets(d: WorkoutDraft, now: number): WorkoutDraft {
  let changed = false;
  const exercises = d.exercises.map((e) => {
    if (e.type !== 'weights' || !e.sets.some((s) => s.at === undefined && setIsComplete(s))) {
      return e;
    }
    changed = true;
    return {
      ...e,
      sets: e.sets.map((s) => (s.at === undefined && setIsComplete(s) ? { ...s, at: now } : s)),
    };
  });
  return changed ? { ...d, exercises } : d;
}

/**
 * The saveable part of a draft, or null if there is nothing worth saving yet.
 *
 * - Segments/intervals are kept only when every field parses.
 * - Sets are kept when they have a complete segment and a timestamp (see stampCompletedSets).
 * - Exercises are kept once they have a name.
 * - The workout needs a valid date and start time and at least one kept exercise.
 * - endTime/endedAt are kept only when endTime is a valid time.
 */
export function toPersistable(d: WorkoutDraft): WorkoutData | null {
  if (!isValidDate(d.date) || !isValidTime(d.startTime)) return null;
  const exercises = d.exercises.map(persistExercise).filter(notNull);
  if (exercises.length === 0) return null;
  const w: WorkoutData = { id: d.id, date: d.date, startTime: d.startTime, exercises };
  if (isValidTime(d.endTime)) {
    w.endTime = d.endTime;
    if (d.endedAt !== undefined) w.endedAt = d.endedAt;
  }
  return w;
}

/** True when two persistable values would store the same thing (used to skip no-op saves). */
export function samePersisted(a: WorkoutData | null, b: WorkoutData | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Turns a stored workout back into an editable draft. */
export function toDraft(w: WorkoutData): WorkoutDraft {
  const draft: WorkoutDraft = {
    id: w.id,
    date: w.date,
    startTime: w.startTime,
    endTime: w.endTime ?? '',
    exercises: w.exercises.map(exerciseToDraft),
  };
  if (w.endedAt !== undefined) draft.endedAt = w.endedAt;
  return draft;
}

function exerciseToDraft(e: Exercise): ExerciseDraft {
  if (e.type === 'weights') {
    const draft: WeightExerciseDraft = {
      id: e.id,
      name: e.name,
      type: 'weights',
      unit: e.unit,
      sets: e.sets.map((set) => ({
        id: newId(),
        at: set.at,
        segments: set.segments.map((s) => ({
          id: newId(),
          reps: String(s.reps),
          weight: String(s.weight),
        })),
      })),
    };
    return draft;
  }
  const draft: CardioExerciseDraft = {
    id: e.id,
    name: e.name,
    type: 'cardio',
    metric: e.metric,
    intervals: e.intervals.map((i) => ({
      id: newId(),
      duration: formatDuration(i.seconds),
      value: String(i.value),
    })),
  };
  return draft;
}
