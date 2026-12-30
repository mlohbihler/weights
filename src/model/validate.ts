import type {
  CardioExerciseDraft,
  ExerciseDraft,
  HiitExerciseDraft,
  IntervalDraft,
  SegmentDraft,
  WeightExerciseDraft,
  WorkoutDraft,
} from './draft';
import { newId } from './draft';
import { isUntouchedCopy } from './edit';
import { formatDuration, parseAmount, parseDuration, parseHiitEffort, parseReps } from './parse';
import { isValidDate, isValidTime } from './time';
import type {
  Exercise,
  HiitSet,
  Interval,
  Location,
  Segment,
  WeightSet,
  WorkoutData,
} from './types';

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
        if (set.endedAt === undefined || segments.length === 0) return null;
        return { startedAt: set.startedAt, endedAt: set.endedAt, segments };
      })
      .filter(notNull);
    return { id: e.id, name, type: 'weights', unit: e.unit, sets };
  }
  if (e.type === 'hiit') {
    const sets = e.sets
      .map((set): HiitSet | null => {
        const g = set.segments[0];
        const effort = g ? parseHiitEffort(g.reps, g.distance ?? '') : null;
        const level = g ? parseAmount(g.weight) : null;
        if (set.endedAt === undefined || effort === null || level === null) return null;
        return { startedAt: set.startedAt, endedAt: set.endedAt, ...effort, level };
      })
      .filter(notNull);
    return { id: e.id, name, type: 'hiit', measure: e.measure, sets };
  }
  // Rows filled in from last time weren't necessarily done.
  const intervals = (e.prefilled ? [] : e.intervals).map(persistInterval).filter(notNull);
  return { id: e.id, name, type: 'cardio', metric: e.metric, intervals };
}

/**
 * The saveable part of a draft, or null if there is nothing worth saving yet.
 *
 * - Segments/intervals are kept only when every field parses.
 * - Sets are kept when they have a complete segment (and so an end time; see recordSetEntry).
 * - Exercises are kept once they have a name.
 * - The workout needs a valid date and start time and at least one kept exercise that
 *   isn't an untouched copy from the last workout (see copyExercisesFrom), so a new
 *   workout is first saved when something is entered. Copies are then saved with it.
 * - `allowEmpty` lifts that: a workout that is already saved must stay saveable after its
 *   last exercise is removed, or the removal would never be stored.
 * - endTime/endedAt are kept only when endTime is a valid time.
 */
export function toPersistable(
  d: WorkoutDraft,
  { allowEmpty = false }: { allowEmpty?: boolean } = {},
): WorkoutData | null {
  if (!isValidDate(d.date) || !isValidTime(d.startTime)) return null;
  const exercises = d.exercises.map(persistExercise).filter(notNull);
  if (!allowEmpty && !d.exercises.some(startsWorkout)) return null;
  const w: WorkoutData = { id: d.id, date: d.date, startTime: d.startTime, exercises };
  if (d.location) w.locationId = d.location.id;
  if (isValidTime(d.endTime)) {
    w.endTime = d.endTime;
    if (d.endedAt !== undefined) w.endedAt = d.endedAt;
  }
  return w;
}

/** Whether the exercise makes a new workout worth saving (see toPersistable). */
function startsWorkout(e: ExerciseDraft): boolean {
  return normalizeName(e.name) !== '' && !isUntouchedCopy(e);
}

/** True when two persistable values would store the same thing (used to skip no-op saves). */
export function samePersisted(a: WorkoutData | null, b: WorkoutData | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Turns a stored workout, and the location it points to, back into an editable draft. */
export function toDraft(w: WorkoutData, location?: Location): WorkoutDraft {
  const draft: WorkoutDraft = {
    id: w.id,
    date: w.date,
    startTime: w.startTime,
    endTime: w.endTime ?? '',
    exercises: w.exercises.map(exerciseToDraft),
  };
  if (w.endedAt !== undefined) draft.endedAt = w.endedAt;
  // Kept even if its record is somehow missing, so saving doesn't move the workout.
  if (w.locationId) draft.location = location ?? { id: w.locationId, name: 'Unnamed location' };
  return draft;
}

function exerciseToDraft(e: Exercise): ExerciseDraft {
  if (e.type === 'weights') {
    const draft: WeightExerciseDraft = {
      id: e.id,
      name: e.name,
      type: 'weights',
      unit: e.unit,
      // A saved exercise's type and unit were already decided; defaults must not change them.
      unitChosen: true,
      typeChosen: true,
      // A saved workout opens as a summary: exercises closed, their sets finished.
      closed: true,
      sets: e.sets.map((set) => ({
        id: newId(),
        startedAt: set.startedAt,
        endedAt: set.endedAt,
        done: true,
        segments: set.segments.map((s) => ({
          id: newId(),
          reps: String(s.reps),
          weight: String(s.weight),
        })),
      })),
    };
    return draft;
  }
  if (e.type === 'hiit') {
    const draft: HiitExerciseDraft = {
      id: e.id,
      name: e.name,
      type: 'hiit',
      measure: e.measure,
      measureChosen: true,
      typeChosen: true,
      closed: true,
      sets: e.sets.map((set) => ({
        id: newId(),
        startedAt: set.startedAt,
        endedAt: set.endedAt,
        done: true,
        segments: [
          {
            id: newId(),
            reps: set.seconds === undefined ? '' : formatDuration(set.seconds),
            distance: set.distance === undefined ? '' : String(set.distance),
            weight: String(set.level),
          },
        ],
      })),
    };
    return draft;
  }
  const draft: CardioExerciseDraft = {
    id: e.id,
    name: e.name,
    type: 'cardio',
    metric: e.metric,
    typeChosen: true,
    closed: true,
    intervals: e.intervals.map((i) => ({
      id: newId(),
      duration: formatDuration(i.seconds),
      value: String(i.value),
    })),
  };
  return draft;
}
