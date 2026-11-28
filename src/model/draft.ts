import type { CardioMetric, Unit } from './types';
import { localDate, localTime } from './time';

/**
 * What the editor holds while the user types. Fields are raw strings so half-typed
 * values survive; every row has an id so Preact can key lists. Converted to the
 * persisted model by toPersistable (validate.ts).
 */

export interface SegmentDraft {
  id: string;
  reps: string;
  weight: string;
}

export interface SetDraft {
  id: string;
  /** Epoch ms when Start set was pressed (the set row is created then). */
  startedAt: number;
  /** Epoch ms of the first entry of reps or weight; see recordSetEntry. */
  endedAt?: number;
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
  sets: SetDraft[];
}

export interface CardioExerciseDraft {
  id: string;
  /** See WeightExerciseDraft.typeChosen. */
  typeChosen?: boolean;
  name: string;
  type: 'cardio';
  metric: CardioMetric;
  intervals: IntervalDraft[];
}

export type ExerciseDraft = WeightExerciseDraft | CardioExerciseDraft;

export interface WorkoutDraft {
  id: string;
  date: string;
  startTime: string;
  /** '' while in progress. */
  endTime: string;
  endedAt?: number;
  exercises: ExerciseDraft[];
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

export function newSegment(reps = '', weight = ''): SegmentDraft {
  return { id: newId(), reps, weight };
}

/**
 * Start set: creates the set row and records its start time. The weight is pre-filled
 * with `weight` (see defaultSetWeight); reps start empty. A pre-filled weight is not an
 * entry, so it doesn't record the end time: typing reps (or changing the weight) does.
 */
export function startSet(now: number, weight = ''): SetDraft {
  return { id: newId(), startedAt: now, segments: [newSegment('', weight)] };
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

export function newCardioExercise(name = ''): CardioExerciseDraft {
  return { id: newId(), name, type: 'cardio', metric: 'level', intervals: [newInterval()] };
}
