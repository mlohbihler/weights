import { describe, expect, it } from 'vitest';
import type { SetDraft, SetExerciseDraft, WeightExerciseDraft } from '../../src/model/draft';
import {
  newHiitExercise,
  newWeightExercise,
  recordSetEntry,
  startSet,
} from '../../src/model/draft';
import {
  applyLastUse,
  chooseUnit,
  defaultSetDistance,
  defaultSetReps,
  defaultSetWeight,
  stepReps,
  stepWeight,
} from '../../src/model/defaults';
import { formatMs, lastEndBefore, restTimerSince, setTimings } from '../../src/model/setTiming';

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
  const last = { maxWeight: 120, startWeight: 100, unit: 'kg' as const };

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

describe('applyLastUse (unit default)', () => {
  const fresh = (): WeightExerciseDraft => ({
    id: 'e',
    name: 'Squat',
    type: 'weights',
    unit: 'kg',
    sets: [],
  });
  const lastLb = { unit: 'lb' as const, maxWeight: 225, startWeight: 200 };

  it('uses the unit from the last use', () => {
    expect(applyLastUse(fresh(), lastLb, 'kg').unit).toBe('lb');
  });

  it('falls back to the settings default when never used', () => {
    expect(applyLastUse(fresh(), undefined, 'lb').unit).toBe('lb');
  });

  it('returns the same object when nothing changes', () => {
    const e = fresh();
    expect(applyLastUse(e, { unit: 'kg', maxWeight: 1, startWeight: 1 }, 'lb')).toBe(e);
  });

  it('never overrides a unit the user chose', () => {
    const chosen = chooseUnit(fresh(), 'kg');
    expect(applyLastUse(chosen, lastLb, 'kg')).toBe(chosen);
  });

  it('leaves the unit alone once sets exist', () => {
    const e = { ...fresh(), sets: [startSet(0, '100')] };
    expect(applyLastUse(e, lastLb, 'kg')).toBe(e);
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

describe('stepWeight', () => {
  it('steps down and up from the current weight', () => {
    expect(stepWeight('130', '', -5)).toBe('125');
    expect(stepWeight(stepWeight('130', '', -5), '', -5)).toBe('120');
    expect(stepWeight('120', '', 5)).toBe('125');
  });

  it('moves by exactly the step, whatever the weight', () => {
    expect(stepWeight('122', '', -5)).toBe('117');
    expect(stepWeight('122', '', 5)).toBe('127');
    expect(stepWeight('52.5', '', 5)).toBe('57.5');
    expect(stepWeight('0.1', '', 0.2)).toBe('0.3');
  });

  it('starts from the fallback when the field is empty, and never goes below 0', () => {
    expect(stepWeight('', '110', -5)).toBe('105');
    expect(stepWeight('', '', 5)).toBe('5');
    expect(stepWeight('3', '', -5)).toBe('0');
    expect(stepWeight('0', '', -5)).toBe('0');
  });
});

describe('stepReps', () => {
  it('steps by one from the current reps', () => {
    expect(stepReps('8', '', 1)).toBe('9');
    expect(stepReps('8', '', -1)).toBe('7');
  });

  it('starts from the previous set (the placeholder) when empty', () => {
    expect(stepReps('', '10', -1)).toBe('9');
    expect(stepReps('', '10', 1)).toBe('11');
  });

  it('starts at 1 going up from nothing, and never goes below 1', () => {
    expect(stepReps('', '', 1)).toBe('1');
    expect(stepReps('', '', -1)).toBe('');
    expect(stepReps('1', '', -1)).toBe('1');
    expect(stepReps('', '1', -1)).toBe('1');
  });
});

describe('defaultSetReps', () => {
  it("repeats the previous set's reps (its first segment), or nothing for the first set", () => {
    const e = newWeightExercise('kg', 'Squat');
    expect(defaultSetReps(e)).toBe('');
    expect(defaultSetReps(e, 12)).toBe('12'); // the first set: the setting
    expect(defaultSetReps(e, 0)).toBe('');
    const set = { ...startSet(0, '100', '8'), id: 's' };
    set.segments.push({ id: 'g', reps: '4', weight: '90' });
    expect(defaultSetReps({ ...e, sets: [set] })).toBe('8');
    const blank = { ...startSet(0, '100'), id: 't' };
    expect(defaultSetReps({ ...e, sets: [blank] })).toBe('');
  });
});

describe('rest before the first set of an exercise', () => {
  const ended = (startedAt: number, endedAt?: number) =>
    endedAt === undefined ? { startedAt } : { startedAt, endedAt };

  it('counts from the latest set before it in any exercise, whatever the order', () => {
    const exercises = [
      { id: 'a', type: 'weights' as const, sets: [ended(0, 50), ended(400, 450)] },
      { id: 'c', type: 'cardio' as const },
      { id: 'b', type: 'weights' as const, sets: [ended(100, 150)] },
      { id: 'd', type: 'weights' as const, sets: [ended(200, 250)] },
    ];
    // d's first set started at 200: a's set ending at 450 came later, so b's (150) counts.
    expect(lastEndBefore(exercises, 'd', 200)).toBe(150);
    // b listed after a but done between a's sets (a superset or out of order).
    expect(lastEndBefore(exercises, 'a', 400)).toBe(250);
    expect(lastEndBefore(exercises, 'b', 100)).toBe(50);
    expect(lastEndBefore(exercises, 'a', 0)).toBeUndefined();
    expect(setTimings([{ startedAt: 250, endedAt: 300 }], 150)[0]?.restMs).toBe(100);
  });
});

describe('restTimerSince', () => {
  const set = (endedAt: number, done = true) => ({ startedAt: endedAt - 10, endedAt, done });

  it("counts from the exercise's own latest set while it's in progress", () => {
    expect(restTimerSince({ sets: [set(100), set(300)] })).toBe(300);
  });

  it('none before the first set, while a set is open, or once the exercise is closed', () => {
    expect(restTimerSince({ sets: [] })).toBeUndefined();
    expect(restTimerSince({ sets: [set(100), { startedAt: 150 }] })).toBeUndefined();
    expect(restTimerSince({ closed: true, sets: [set(100)] })).toBeUndefined();
  });
});

describe('HIIT set defaults', () => {
  const hiit = (reps: string, weight: string): SetExerciseDraft => ({
    ...newHiitExercise('time', 'Rower'),
    sets: [{ ...startSet(1), segments: [{ id: 'g', reps, weight }] }],
  });
  const far = (distance: string): SetExerciseDraft => ({
    ...newHiitExercise('distance', 'Rower'),
    sets: [{ ...startSet(1), segments: [{ id: 'g', reps: '', weight: '8', distance }] }],
  });

  it('the next set starts with the time (as m:ss) or distance, and level, of the one before', () => {
    expect(defaultSetReps(hiit('30', '8'), 12)).toBe('0:30');
    expect(defaultSetDistance(hiit('30', '8'))).toBeUndefined();
    expect(defaultSetDistance(far(' 120 '))).toBe('120');
    expect(defaultSetReps(far('120'), 12)).toBe('');
    expect(defaultSetDistance(far(''))).toBe('');
    expect(defaultSetWeight(hiit('30', '8'))).toBe('8');
    expect(defaultSetReps(hiit('', '8'), 12)).toBe('');
  });

  it('the first set starts at the level from last time', () => {
    const fresh = newHiitExercise('time', 'Rower');
    expect(defaultSetWeight(fresh, undefined, 9)).toBe('9');
    expect(defaultSetWeight(fresh)).toBe('');
    // A later set follows the set before, not last time.
    expect(defaultSetWeight(hiit('30', '8'), undefined, 9)).toBe('8');
  });
});
