import { signal } from '@preact/signals';
import type { Unit } from '../model/types';

export interface Settings {
  /**
   * Unit for weights exercises that have never been logged. An exercise that has been
   * logged before keeps the unit it was last logged in.
   */
  defaultUnit: Unit;
  /** How much one tap of the weight − / + buttons changes the weight, per unit. */
  weightStep: Record<Unit, number>;
  /** Reps filled in when a drop is added with + drop; 0 leaves them empty. */
  dropReps: number;
  /**
   * Reps filled in for the first set of an exercise; later sets repeat the previous set's.
   * 0 leaves them empty.
   */
  firstSetReps: number;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  defaultUnit: 'kg',
  weightStep: { kg: 5, lb: 5 },
  dropReps: 3,
  firstSetReps: 12,
};

/** The weight steps Settings offers: common plate, dumbbell and weight-stack increments. */
export const WEIGHT_STEP_CHOICES: Readonly<Record<Unit, readonly number[]>> = {
  kg: [0.5, 1, 1.25, 2, 2.5, 5, 10],
  lb: [1, 1.25, 2.5, 5, 10, 15, 20],
};

/** The reps in a new drop that Settings offers: 0 ("Leave empty"), then 1 to 15. */
export const DROP_REPS_CHOICES: readonly number[] = Array.from({ length: 16 }, (_, i) => i);

/** The reps in a first set that Settings offers: 0 ("Leave empty"), then 1 to 30. */
export const FIRST_SET_REPS_CHOICES: readonly number[] = Array.from({ length: 31 }, (_, i) => i);

/**
 * Where settings are saved, in localStorage. Settings are a few bytes that every screen
 * needs at startup, so they live there (synchronous) rather than in IndexedDB. The
 * origin (serotonin.ai) is shared with other apps, hence the prefix.
 */
export const SETTINGS_KEY = 'weights:settings';

/** A saved step outside (0, MAX_STEP] is treated as damaged. */
const MAX_STEP = 100;
/** Saved reps settings that aren't a whole number in [0, MAX_DROP_REPS] are treated as damaged. */
const MAX_DROP_REPS = 100;

/** The part of the Storage API that settings use (so tests can pass their own). */
export interface SettingsStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function validStep(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_STEP ? v : undefined;
}

function validDropReps(v: unknown): number | undefined {
  return Number.isInteger(v) && typeof v === 'number' && v >= 0 && v <= MAX_DROP_REPS
    ? v
    : undefined;
}

/**
 * Settings from their saved JSON. Anything missing or invalid (nothing saved yet, a
 * damaged value, a field this version doesn't know) falls back to its default, field by
 * field, so one bad value never resets the rest.
 */
export function parseSettings(json: string | null): Settings {
  let saved: unknown;
  try {
    saved = json ? JSON.parse(json) : undefined;
  } catch {
    saved = undefined;
  }
  const s = isRecord(saved) ? saved : {};
  const steps = isRecord(s.weightStep) ? s.weightStep : {};
  return {
    defaultUnit:
      s.defaultUnit === 'kg' || s.defaultUnit === 'lb'
        ? s.defaultUnit
        : DEFAULT_SETTINGS.defaultUnit,
    weightStep: {
      kg: validStep(steps.kg) ?? DEFAULT_SETTINGS.weightStep.kg,
      lb: validStep(steps.lb) ?? DEFAULT_SETTINGS.weightStep.lb,
    },
    dropReps: validDropReps(s.dropReps) ?? DEFAULT_SETTINGS.dropReps,
    firstSetReps: validDropReps(s.firstSetReps) ?? DEFAULT_SETTINGS.firstSetReps,
  };
}

/** This device's localStorage, if the browser lets the page use it (it can be blocked). */
function localStore(): SettingsStore | undefined {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return typeof s?.getItem === 'function' ? s : undefined;
  } catch {
    return undefined;
  }
}

export function loadSettings(store: SettingsStore | undefined = localStore()): Settings {
  try {
    return parseSettings(store?.getItem(SETTINGS_KEY) ?? null);
  } catch {
    return parseSettings(null);
  }
}

/** The current settings. Components that read it during render update when it changes. */
export const settings = signal<Settings>(loadSettings());

/**
 * Applies a change and saves it on this device. If it can't be saved (storage blocked
 * or full), the change still applies until the app is closed.
 */
export function updateSettings(
  change: Partial<Settings>,
  store: SettingsStore | undefined = localStore(),
): void {
  const next = { ...settings.value, ...change };
  settings.value = next;
  try {
    store?.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch (e) {
    console.error('Could not save settings', e);
  }
}

// Another tab or window of the app changed (or cleared) the settings.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === SETTINGS_KEY || e.key === null) settings.value = loadSettings();
  });
}
