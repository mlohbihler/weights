import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  loadSettings,
  parseSettings,
  settings,
  SETTINGS_KEY,
  updateSettings,
  type SettingsStore,
} from '../../src/state/settings';

function memoryStore(initial: Record<string, string> = {}): SettingsStore {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

afterEach(() => {
  settings.value = { ...DEFAULT_SETTINGS };
});

describe('parseSettings', () => {
  it('uses the defaults when nothing is saved', () => {
    expect(parseSettings(null)).toEqual({
      defaultUnit: 'kg',
      weightStep: { kg: 5, lb: 5 },
      dropReps: 3,
      firstSetReps: 12,
    });
  });

  it('reads saved settings', () => {
    expect(
      parseSettings('{"defaultUnit":"lb","weightStep":{"kg":2.5,"lb":10},"dropReps":5}'),
    ).toEqual({
      defaultUnit: 'lb',
      weightStep: { kg: 2.5, lb: 10 },
      dropReps: 5,
      firstSetReps: 12,
    });
  });

  it('replaces only the fields that are missing or invalid', () => {
    expect(parseSettings('{"defaultUnit":"stone","weightStep":{"kg":-1,"lb":2.5}}')).toEqual({
      defaultUnit: 'kg',
      weightStep: { kg: 5, lb: 2.5 },
      dropReps: 3,
      firstSetReps: 12,
    });
    expect(parseSettings('{"defaultUnit":"lb"}')).toEqual({
      ...DEFAULT_SETTINGS,
      defaultUnit: 'lb',
    });
    expect(parseSettings('{"weightStep":{"kg":"2.5","lb":1000}}')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"weightStep":{"kg":0,"lb":null}}')).toEqual(DEFAULT_SETTINGS);
  });

  it('accepts whole drop reps from 0 (leave empty) up, and nothing else', () => {
    expect(parseSettings('{"dropReps":0}').dropReps).toBe(0);
    expect(parseSettings('{"dropReps":12}').dropReps).toBe(12);
    for (const bad of ['2.5', '-1', '"3"', '101', 'null', 'true']) {
      expect(parseSettings(`{"dropReps":${bad}}`).dropReps).toBe(3);
    }
  });

  it.each(['not json', '[]', '42', 'null', '"lb"', ''])('ignores damaged JSON: %j', (json) => {
    expect(parseSettings(json)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('loading and saving', () => {
  it('loads from the store, or uses the defaults without one or when it fails', () => {
    const store = memoryStore({ [SETTINGS_KEY]: '{"defaultUnit":"lb"}' });
    expect(loadSettings(store).defaultUnit).toBe('lb');
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const blocked: SettingsStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {},
    };
    expect(loadSettings(blocked)).toEqual(DEFAULT_SETTINGS);
  });

  it('updateSettings applies a change and saves all the settings', () => {
    const store = memoryStore();
    updateSettings({ defaultUnit: 'lb' }, store);
    updateSettings({ weightStep: { kg: 2.5, lb: 5 } }, store);
    updateSettings({ dropReps: 4, firstSetReps: 12 }, store);
    expect(settings.value).toEqual({
      defaultUnit: 'lb',
      weightStep: { kg: 2.5, lb: 5 },
      dropReps: 4,
      firstSetReps: 12,
    });
    expect(loadSettings(store)).toEqual(settings.value);
  });

  it('a change that cannot be saved still applies until the app closes', () => {
    const full: SettingsStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      updateSettings({ defaultUnit: 'lb' }, full);
      expect(settings.value.defaultUnit).toBe('lb');
      expect(error).toHaveBeenCalledOnce();
    } finally {
      error.mockRestore();
    }
  });
});
