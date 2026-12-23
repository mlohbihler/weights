import type { SetExerciseDraft, WeightExerciseDraft } from './draft';
import { formatDuration, parseAmount, parseHiitDistance, parseHiitTime, parseReps } from './parse';
import type { Unit } from './types';

/** How an exercise was done the last time it was used (see findLastUse). */
export interface LastUse {
  /** The unit it was logged in. */
  unit: Unit;
  /** The heaviest weight used, in that unit. */
  maxWeight: number;
  /** The weight its first set started at (before any drops), in that unit. */
  startWeight: number;
}

/**
 * Sets the exercise's unit to the one from its last use (or `fallback`, the settings
 * default, if it has never been used). Called when the exercise is named. Leaves the
 * unit alone once the user has chosen it, or once sets exist, since changing the unit
 * then would change the meaning of weights already entered. Returns the same object
 * when nothing changes.
 */
export function applyLastUse(
  exercise: WeightExerciseDraft,
  last: LastUse | undefined,
  fallback: Unit,
): WeightExerciseDraft {
  if (exercise.unitChosen || exercise.sets.length > 0) return exercise;
  const unit = last?.unit ?? fallback;
  return unit === exercise.unit ? exercise : { ...exercise, unit };
}

/** The user picked a unit: apply it and stop defaults from overriding it. */
export function chooseUnit(exercise: WeightExerciseDraft, unit: Unit): WeightExerciseDraft {
  return { ...exercise, unit, unitChosen: true };
}

/**
 * The weight to pre-fill when starting a set:
 * - Later sets: the lowest weight in the previous set (the last drop, for a drop set).
 *   If the previous set has no valid weight, earlier sets are tried.
 * - First set, or no earlier set has a weight: the heaviest weight from the last
 *   workout with this exercise (`last`, from findLastUse), if the unit matches (it won't if the user switched units).
 * - A HIIT exercise's "weight" is its level: the previous set's, or for the first set
 *   `lastLevel`, the level it started at last time (from findLastLevel).
 * - Otherwise empty.
 */
export function defaultSetWeight(
  exercise: SetExerciseDraft,
  last?: LastUse,
  lastLevel?: number,
): string {
  for (let i = exercise.sets.length - 1; i >= 0; i--) {
    const weights = (exercise.sets[i]?.segments ?? [])
      .map((s) => parseAmount(s.weight))
      .filter((w): w is number => w !== null);
    if (weights.length > 0) return String(Math.min(...weights));
  }
  if (exercise.type === 'hiit') return lastLevel === undefined ? '' : String(lastLevel);
  return last?.unit === exercise.unit ? String(last.maxWeight) : '';
}

/**
 * The reps to pre-fill when starting a set: the previous set's (its first segment, for a
 * drop set), since sets are often repeated as they were. The first set gets `firstSet`
 * (the Reps in a first set setting; 0 leaves it empty). A HIIT set's "reps" are its time
 * (see HiitExerciseDraft; its distance is defaultSetDistance).
 */
export function defaultSetReps(exercise: SetExerciseDraft, firstSet = 0): string {
  const previous = exercise.sets[exercise.sets.length - 1];
  if (!previous) return firstSet > 0 ? String(firstSet) : '';
  const reps = previous.segments[0]?.reps ?? '';
  if (exercise.type === 'hiit') {
    if (exercise.measure === 'distance') return '';
    // As it would be shown: "30" becomes "0:30".
    const seconds = parseHiitTime(reps);
    return seconds === null ? '' : formatDuration(seconds);
  }
  return parseReps(reps) === null ? '' : reps.trim();
}

/** A new set's distance, for a HIIT exercise that records distances: the previous set's. */
export function defaultSetDistance(exercise: SetExerciseDraft): string | undefined {
  if (exercise.type !== 'hiit' || exercise.measure !== 'distance') return undefined;
  const typed = exercise.sets[exercise.sets.length - 1]?.segments[0]?.distance ?? '';
  const distance = parseHiitDistance(typed);
  return distance === null ? '' : String(distance);
}

/**
 * The weight after one tap of − or +: `current` (or `fallback` when the field is empty,
 * e.g. the placeholder from the previous drop) moved by exactly `delta` (122 − 5 gives
 * 117), never below 0.
 */
export function stepWeight(current: string, fallback: string, delta: number): string {
  const base = parseAmount(current) ?? parseAmount(fallback) ?? 0;
  // Rounded to clear floating-point noise: 0.1 + 0.2 is 0.30000000000000004.
  return String(Math.max(0, Math.round((base + delta) * 1000) / 1000));
}

/**
 * The reps after one tap of − or +: `current` (or `fallback`, the previous set's reps
 * shown as the placeholder, when the field is empty) moved by `delta`. Never goes below
 * 1; stepping down from 1, or from an empty field with nothing to fall back on, leaves
 * the value as it was.
 */
export function stepReps(current: string, fallback: string, delta: number): string {
  const base = parseReps(current) ?? parseReps(fallback);
  if (base === null) return delta > 0 ? String(delta) : current;
  const next = base + delta;
  return next >= 1 ? String(next) : current || String(base);
}
