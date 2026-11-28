import type { Unit } from '../model/types';

/**
 * Unit for weights exercises that have never been used. Becomes a user setting in
 * milestone 8 (Settings screen); fixed for now.
 */
export const DEFAULT_UNIT: Unit = 'kg';

/**
 * How much one tap of the weight − / + buttons changes the weight. Becomes a setting
 * in milestone 8.
 */
export const WEIGHT_STEP: Record<Unit, number> = { kg: 5, lb: 5 };
