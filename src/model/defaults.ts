import type { WeightExerciseDraft } from './draft';
import { parseAmount } from './parse';
import type { Unit } from './types';

/** The heaviest weight used for an exercise in the last workout that had it. */
export interface LastWeights {
  maxWeight: number;
  unit: Unit;
}

/**
 * The weight to pre-fill when starting a set:
 * - Later sets: the lowest weight in the previous set (the last drop, for a drop set).
 *   If the previous set has no valid weight, earlier sets are tried.
 * - First set, or no earlier set has a weight: the heaviest weight from the last
 *   workout with this exercise (`last`, looked up by findLastWeights), if its unit matches.
 * - Otherwise empty.
 */
export function defaultSetWeight(exercise: WeightExerciseDraft, last?: LastWeights): string {
  for (let i = exercise.sets.length - 1; i >= 0; i--) {
    const weights = (exercise.sets[i]?.segments ?? [])
      .map((s) => parseAmount(s.weight))
      .filter((w): w is number => w !== null);
    if (weights.length > 0) return String(Math.min(...weights));
  }
  return last && last.unit === exercise.unit ? String(last.maxWeight) : '';
}
