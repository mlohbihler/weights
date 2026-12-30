import type { CardioMetric, Exercise, HiitMeasure, Location, Unit, WorkoutData } from './types';
import { localDate, localTime } from './time';
import { nameKey } from './validate';

/**
 * What the editor holds while the user types. Fields are raw strings so half-typed
 * values survive; every row has an id so Preact can key lists. Converted to the
 * persisted model by toPersistable (validate.ts).
 */

export interface SegmentDraft {
  id: string;
  reps: string;
  weight: string;
  /** A HIIT set's distance (see HiitExerciseDraft); absent for weights. */
  distance?: string;
}

export interface SetDraft {
  id: string;
  /** Epoch ms when Start set was pressed (the set row is created then). */
  startedAt: number;
  /** Epoch ms of the first entry of reps or weight; see recordSetEntry. */
  endedAt?: number;
  /**
   * Finished: shown as a compact read-only line even though it's the latest set (Done, or
   * loaded from the database). Screen state only; not saved.
   */
  done?: boolean;
  segments: SegmentDraft[];
}

export interface IntervalDraft {
  id: string;
  duration: string;
  value: string;
}

export interface WeightExerciseDraft {
  id: string;
  name: string;
  type: 'weights';
  unit: Unit;
  /** True once the user picks the unit themselves; stops applyLastUse from changing it. */
  unitChosen?: boolean;
  /** True once the user picks the type themselves; stops name-based type defaults. */
  typeChosen?: boolean;
  /**
   * Copied from the last workout when this one was created (see copyExercisesFrom). Until
   * something is entered into it, it doesn't make a new workout worth saving, so opening
   * New workout and leaving again stores nothing (see toPersistable).
   */
  planned?: boolean;
  /** Closed with Done, or not started yet: a compact summary until tapped. Screen state only. */
  closed?: boolean;
  sets: SetDraft[];
}

export interface CardioExerciseDraft {
  id: string;
  /** See WeightExerciseDraft.typeChosen. */
  typeChosen?: boolean;
  /** See WeightExerciseDraft.planned. */
  planned?: boolean;
  /** See WeightExerciseDraft.closed. */
  closed?: boolean;
  name: string;
  type: 'cardio';
  metric: CardioMetric;
  /**
   * The rows were filled in from last time (see prefillCardio) and not confirmed yet, by Done
   * or by changing something. Until then they count as nothing entered and aren't saved.
   */
  prefilled?: boolean;
  intervals: IntervalDraft[];
}

/**
 * A HIIT exercise. Its sets are SetDrafts with exactly one segment, whose `reps` holds the
 * time or `distance` the distance (per `measure`), and `weight` the level, so sets work as for
 * weights: Start set, End set, rest, editing and the set menu.
 */
export interface HiitExerciseDraft {
  id: string;
  name: string;
  type: 'hiit';
  measure: HiitMeasure;
  /** True once the user picks time or distance themselves. */
  measureChosen?: boolean;
  /** See WeightExerciseDraft.typeChosen. */
  typeChosen?: boolean;
  /** See WeightExerciseDraft.planned. */
  planned?: boolean;
  /** See WeightExerciseDraft.closed. */
  closed?: boolean;
  sets: SetDraft[];
}

export type ExerciseDraft = WeightExerciseDraft | CardioExerciseDraft | HiitExerciseDraft;
/** The exercise types that have timed sets. */
export type SetExerciseDraft = WeightExerciseDraft | HiitExerciseDraft;

export interface WorkoutDraft {
  id: string;
  date: string;
  startTime: string;
  /** '' while in progress. */
  endTime: string;
  endedAt?: number;
  /** Where it's done. A new one is stored when the workout is saved. */
  location?: Location;
  exercises: ExerciseDraft[];
  /** Date of the workout the exercises were copied from (see copyExercisesFrom). Not saved. */
  copiedFrom?: string;
}

export const newId = (): string => crypto.randomUUID();

export function newWorkoutDraft(now: Date): WorkoutDraft {
  return {
    id: newId(),
    date: localDate(now),
    startTime: localTime(now),
    endTime: '',
    exercises: [],
  };
}

/**
 * Starts a new workout with the exercises of the last one at its location, in the order they were
 * started (see inStartedOrder), on the assumption that the workout will be the same:
 * names, types and units, but no sets. Each name is copied once. The
 * copies are marked `planned`, and closed to one line until they're opened. Their type and unit aren't marked as chosen, so renaming a
 * copy picks up the new name's defaults just as typing it would.
 */
export function copyExercisesFrom(
  draft: WorkoutDraft,
  previous: Pick<WorkoutData, 'date' | 'exercises'> | undefined,
): WorkoutDraft {
  if (!previous || previous.exercises.length === 0) return draft;
  return {
    ...draft,
    exercises: inStartedOrder(previous.exercises)
      .filter((e, i, all) => all.findIndex((x) => nameKey(x.name) === nameKey(e.name)) === i)
      .map(planExercise),
    copiedFrom: previous.date,
  };
}

/**
 * Exercises ordered by when their first set was started. Cardio and exercises without
 * sets have no start time, so they keep their places in the list (a cardio warm-up stays
 * first) and the others are sorted among the places left.
 */
function inStartedOrder(exercises: readonly Exercise[]): Exercise[] {
  const startOf = (e: Exercise) =>
    e.type !== 'cardio' && e.sets.length > 0
      ? Math.min(...e.sets.map((s) => s.startedAt))
      : undefined;
  const started = exercises
    .flatMap((exercise) => {
      const at = startOf(exercise);
      return at === undefined ? [] : [{ exercise, at }];
    })
    .sort((a, b) => a.at - b.at);
  let next = 0;
  return exercises.map((e) => (startOf(e) === undefined ? e : (started[next++]?.exercise ?? e)));
}

function planExercise(e: Exercise): ExerciseDraft {
  const plan = { planned: true, closed: true } as const;
  if (e.type === 'weights') return { ...newWeightExercise(e.unit, e.name), ...plan };
  if (e.type === 'hiit') return { ...newHiitExercise(e.measure, e.name), ...plan };
  return { ...newCardioExercise(e.name), metric: e.metric, ...plan };
}

export function newSegment(reps = '', weight = '', distance?: string): SegmentDraft {
  return distance === undefined
    ? { id: newId(), reps, weight }
    : { id: newId(), reps, weight, distance };
}

/**
 * Start set: creates the set row and records its start time. Reps and weight are
 * pre-filled with `reps` and `weight` (see defaultSetReps, defaultSetWeight), and a HIIT
 * set's distance with `distance`. Pre-filled
 * values aren't an entry, so they don't record the end time: entering reps does, or
 * End set / Done for a set left as it was filled in (see finishSet).
 */
export function startSet(now: number, weight = '', reps = '', distance?: string): SetDraft {
  return { id: newId(), startedAt: now, segments: [newSegment(reps, weight, distance)] };
}

/**
 * Records the set's end time on the first entry of reps or weight. The editor calls
 * this on every input event in the set; only the first one has an effect. Returns the
 * same object when the end is already recorded.
 */
export function recordSetEntry(set: SetDraft, now: number): SetDraft {
  return set.endedAt === undefined ? { ...set, endedAt: now } : set;
}

export function newInterval(duration = '', value = ''): IntervalDraft {
  return { id: newId(), duration, value };
}

export function newWeightExercise(unit: Unit, name = ''): WeightExerciseDraft {
  return { id: newId(), name, type: 'weights', unit, sets: [] };
}

export function newHiitExercise(measure: HiitMeasure = 'time', name = ''): HiitExerciseDraft {
  return { id: newId(), name, type: 'hiit', measure, sets: [] };
}

export function newCardioExercise(name = ''): CardioExerciseDraft {
  return { id: newId(), name, type: 'cardio', metric: 'level', intervals: [newInterval()] };
}
