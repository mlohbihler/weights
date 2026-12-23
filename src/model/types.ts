/** Persisted data model. Only complete values ever reach these types (see validate.ts). */

export type Unit = 'kg' | 'lb';
/** Only 'level' for v1; kept as a union so more metrics can be added later. */
export type CardioMetric = 'level';
export type ExerciseType = 'weights' | 'cardio' | 'hiit';
/** What a HIIT exercise's sets record besides the level: a time or a distance (no unit). */
export type HiitMeasure = 'time' | 'distance';

/** One "reps at weight" part of a set, e.g. "8 at 120". */
export interface Segment {
  reps: number;
  weight: number;
}

/**
 * One set of a weights exercise. The two timestamps are hidden by default (shown under
 * "details") and feed the timing metrics in setTiming.ts.
 */
export interface WeightSet {
  /** Epoch ms when Start set was pressed. */
  startedAt: number;
  /** Epoch ms of the first entry of reps or weight in this set. */
  endedAt: number;
  /** One or more segments; more than one = drop set. */
  segments: Segment[];
}

/** One cardio interval, e.g. "1:30 at 10". */
export interface Interval {
  seconds: number;
  value: number;
}

export interface WeightExercise {
  id: string;
  name: string;
  type: 'weights';
  unit: Unit;
  sets: WeightSet[];
}

export interface CardioExercise {
  id: string;
  name: string;
  type: 'cardio';
  metric: CardioMetric;
  intervals: Interval[];
}

/**
 * One HIIT set: a time or a distance (per the exercise's measure) at a level, e.g. "0:30 at
 * level 8". Sets saved while an exercise could have both may have both. Timestamps as in
 * WeightSet.
 */
export interface HiitSet {
  startedAt: number;
  endedAt: number;
  /** How long it took. */
  seconds?: number;
  /** How far, with no unit. */
  distance?: number;
  level: number;
}

export interface HiitExercise {
  id: string;
  name: string;
  type: 'hiit';
  measure: HiitMeasure;
  sets: HiitSet[];
}

export type Exercise = WeightExercise | CardioExercise | HiitExercise;

/** A workout as produced from a draft, before the database stamps it. */
export interface WorkoutData {
  id: string;
  /** Local date, 'YYYY-MM-DD'. */
  date: string;
  /** Local time, 'HH:mm' (24h). Several workouts may share a date. */
  startTime: string;
  /** 'HH:mm'; absent while the workout is in progress. */
  endTime?: string;
  /** Epoch ms when End was pressed; drives the Resume window. Only present with endTime. */
  endedAt?: number;
  /** Where it was done, e.g. "Home" or a gym's name; absent when not given. */
  location?: string;
  exercises: Exercise[];
}

export interface Workout extends WorkoutData {
  updatedAt: number;
}

interface NameStats {
  /** Normalised lookup key (see nameKey). */
  key: string;
  /** Display form, as last entered. */
  name: string;
  /** Epoch ms of the last save that used this name. */
  lastUsed: number;
  /** Number of workouts that use this name. */
  useCount: number;
}

/** Entry in the exercise-name cache that feeds the combo box. */
export type ExerciseName = NameStats &
  (
    | { type: 'weights'; unit: Unit }
    | { type: 'cardio'; metric: CardioMetric }
    | { type: 'hiit'; measure: HiitMeasure }
  );
