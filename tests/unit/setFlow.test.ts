import { describe, expect, it } from 'vitest';
import type { SetDraft, WeightExerciseDraft } from '../../src/model/draft';
import { recordSetEntry, startSet } from '../../src/model/draft';
import { defaultSetWeight } from '../../src/model/defaults';
import { formatMs, setTimings } from '../../src/model/setTiming';

describe('set flow', () => {
  it('Start set creates an empty row with the start time and no end', () => {
    const set = startSet(1000);
    expect(set.startedAt).toBe(1000);
    expect(set).not.toHaveProperty('endedAt');
    expect(set.segments).toMatchObject([{ reps: '', weight: '' }]);
  });

  it('the first entry records the end; later entries do not move it', () => {
    const entered = recordSetEntry(startSet(1000), 41_000);
    expect(entered.endedAt).toBe(41_000);
    expect(recordSetEntry(entered, 99_000)).toBe(entered);
  });

  it('Start set can pre-fill the weight without recording an end', () => {
    const set = startSet(1000, '120');
    expect(set.segments).toMatchObject([{ reps: '', weight: '120' }]);
    expect(set).not.toHaveProperty('endedAt');
  });
});

describe('defaultSetWeight', () => {
  const set = (...weights: string[]): SetDraft => ({
    id: 's',
    startedAt: 0,
    endedAt: 1,
    segments: weights.map((weight, i) => ({ id: `g${i}`, reps: '8', weight })),
  });
  const exercise = (sets: SetDraft[], unit: 'kg' | 'lb' = 'kg'): WeightExerciseDraft => ({
    id: 'e',
    name: 'Chest press',
    type: 'weights',
    unit,
    sets,
  });
  const last = { maxWeight: 120, unit: 'kg' as const };

  it('first set: the heaviest weight from the last workout with the exercise', () => {
    expect(defaultSetWeight(exercise([]), last)).toBe('120');
  });

  it('first set: nothing when there is no history or the unit differs', () => {
    expect(defaultSetWeight(exercise([]))).toBe('');
    expect(defaultSetWeight(exercise([], 'lb'), last)).toBe('');
  });

  it('later sets: the lowest weight of the previous set', () => {
    expect(defaultSetWeight(exercise([set('120'), set('120', '110', '100')]), last)).toBe('100');
    expect(defaultSetWeight(exercise([set('52.5')]))).toBe('52.5');
  });

  it('skips back over sets with no valid weight, then falls back to history', () => {
    expect(defaultSetWeight(exercise([set('110'), set('')]), last)).toBe('110');
    expect(defaultSetWeight(exercise([set(''), set('x')]), last)).toBe('120');
  });
});

describe('setTimings', () => {
  it('gives each set its duration and the rest since the previous set ended', () => {
    const t = setTimings([
      { startedAt: 0, endedAt: 40_000 },
      { startedAt: 145_000, endedAt: 180_000 },
      { startedAt: 270_000 }, // in progress
    ]);
    expect(t).toEqual([
      { durationMs: 40_000 },
      { durationMs: 35_000, restMs: 105_000 },
      { restMs: 90_000 },
    ]);
  });

  it('leaves out negative values', () => {
    expect(
      setTimings([
        { startedAt: 100_000, endedAt: 50_000 },
        { startedAt: 10_000, endedAt: 20_000 },
      ]),
    ).toEqual([{}, { durationMs: 10_000 }]);
  });

  it('formats milliseconds as m:ss', () => {
    expect(formatMs(105_400)).toBe('1:45');
    expect(formatMs(3_723_000)).toBe('1:02:03');
  });
});
