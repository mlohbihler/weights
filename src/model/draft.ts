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
  /** Epoch ms when the set first had a complete segment; set by stampCompletedSets. */
  at?: number;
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
  sets: SetDraft[];
}

export interface CardioExerciseDraft {
  id: string;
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

/** A new set, pre-filled from the previous one (if any) to save typing. */
export function newSet(previous?: SetDraft): SetDraft {
  const segments = previous?.segments.map((s) => newSegment(s.reps, s.weight)) ?? [];
  return { id: newId(), segments: segments.length > 0 ? segments : [newSegment()] };
}

export function newInterval(duration = '', value = ''): IntervalDraft {
  return { id: newId(), duration, value };
}

export function newWeightExercise(unit: Unit, name = ''): WeightExerciseDraft {
  return { id: newId(), name, type: 'weights', unit, sets: [newSet()] };
}

export function newCardioExercise(name = ''): CardioExerciseDraft {
  return { id: newId(), name, type: 'cardio', metric: 'level', intervals: [newInterval()] };
}
