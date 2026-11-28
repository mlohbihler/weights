import { describe, expect, it } from 'vitest';
import type { WorkoutDraft } from '../../src/model/draft';
import { newCardioExercise, newWeightExercise, startSet } from '../../src/model/draft';
import {
  addExercise,
  addInterval,
  changeType,
  editInterval,
  isFresh,
  removeInterval,
  addSegment,
  addSet,
  editSegment,
  removeExercise,
  removeSegment,
  removeSet,
} from '../../src/model/edit';

function base(): WorkoutDraft {
  return { id: 'w', date: '2026-11-27', startTime: '18:00', endTime: '', exercises: [] };
}

function withSets() {
  let d = addExercise(base(), { ...newWeightExercise('kg', 'Squat'), id: 'e' });
  d = addSet(d, 'e', { ...startSet(1000, '100'), id: 's1' });
  d = addSet(d, 'e', { ...startSet(2000, '100'), id: 's2' });
  return d;
}

const sets = (d: WorkoutDraft) => {
  const e = d.exercises[0];
  return e?.type === 'weights' ? e.sets : [];
};

describe('edit helpers', () => {
  it('editing a segment updates it and records the set end once', () => {
    let d = withSets();
    const seg = sets(d)[0]?.segments[0]?.id ?? '';
    d = editSegment(d, 'e', 's1', seg, 'reps', '8', 5000);
    d = editSegment(d, 'e', 's1', seg, 'reps', '10', 9000);
    expect(sets(d)[0]).toMatchObject({ endedAt: 5000, segments: [{ reps: '10', weight: '100' }] });
    expect(sets(d)[1]).not.toHaveProperty('endedAt');
  });

  it('changing only the weight does not record the set end', () => {
    let d = withSets();
    const seg = sets(d)[0]?.segments[0]?.id ?? '';
    d = editSegment(d, 'e', 's1', seg, 'weight', '120', 5000);
    expect(sets(d)[0]).toMatchObject({ segments: [{ weight: '120' }] });
    expect(sets(d)[0]).not.toHaveProperty('endedAt');
  });

  it('adds a drop segment', () => {
    const d = addSegment(withSets(), 'e', 's2');
    expect(sets(d)[1]?.segments).toHaveLength(2);
  });

  it('removes a set and restores it in place', () => {
    const { draft, restore } = removeSet(withSets(), 'e', 's1');
    expect(sets(draft).map((s) => s.id)).toEqual(['s2']);
    const back = restore(addSet(draft, 'e', { ...startSet(3000), id: 's3' }));
    expect(sets(back).map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    expect(restore(back)).toEqual(back); // already there: no duplicate
  });

  it('removing the only segment removes the set', () => {
    const d = withSets();
    const seg = sets(d)[0]?.segments[0]?.id ?? '';
    expect(sets(removeSegment(d, 'e', 's1', seg).draft).map((s) => s.id)).toEqual(['s2']);
  });

  it('removes a drop segment and restores it', () => {
    const d = addSegment(withSets(), 'e', 's1');
    const [first, second] = sets(d)[0]?.segments ?? [];
    const { draft, restore } = removeSegment(d, 'e', 's1', first?.id ?? '');
    expect(sets(draft)[0]?.segments.map((g) => g.id)).toEqual([second?.id]);
    expect(sets(restore(draft))[0]?.segments.map((g) => g.id)).toEqual([first?.id, second?.id]);
  });

  it('removes an exercise and restores it at its old position', () => {
    let d = withSets();
    d = addExercise(d, { ...newWeightExercise('kg', 'Bench'), id: 'e2' });
    const { draft, restore } = removeExercise(d, 'e');
    expect(draft.exercises.map((e) => e.id)).toEqual(['e2']);
    expect(restore(draft).exercises.map((e) => e.id)).toEqual(['e', 'e2']);
  });

  it('restoring after the exercise itself was removed puts the set nowhere', () => {
    const { draft, restore } = removeSet(withSets(), 'e', 's1');
    const gone = removeExercise(draft, 'e').draft;
    expect(restore(gone).exercises).toEqual([]);
  });
});

describe('cardio edits', () => {
  const cardio = () => addExercise(base(), { ...newCardioExercise('Step machine'), id: 'c' });
  const intervals = (d: WorkoutDraft) => {
    const e = d.exercises[0];
    return e?.type === 'cardio' ? e.intervals : [];
  };

  it('adds, edits and removes intervals with undo', () => {
    let d = addInterval(cardio(), 'c');
    const [a, b] = intervals(d);
    d = editInterval(d, 'c', a?.id ?? '', 'duration', '1:30');
    d = editInterval(d, 'c', a?.id ?? '', 'value', '10');
    expect(intervals(d)[0]).toMatchObject({ duration: '1:30', value: '10' });
    const { draft, restore } = removeInterval(d, 'c', a?.id ?? '');
    expect(intervals(draft).map((i) => i.id)).toEqual([b?.id]);
    expect(intervals(restore(draft)).map((i) => i.id)).toEqual([a?.id, b?.id]);
  });
});

describe('changeType', () => {
  it('switches a fresh exercise, keeping id and name', () => {
    const w = { ...newWeightExercise('kg', 'Rower'), id: 'x' };
    const c = changeType(w, 'cardio', 'kg', true);
    expect(c).toMatchObject({ id: 'x', name: 'Rower', type: 'cardio', typeChosen: true });
    expect(changeType(c, 'weights', 'lb', false)).toMatchObject({
      type: 'weights',
      unit: 'lb',
      typeChosen: true,
    });
  });

  it('never switches once something is entered', () => {
    const w = { ...newWeightExercise('kg', 'Squat'), sets: [startSet(0, '100')] };
    expect(isFresh(w)).toBe(false);
    expect(changeType(w, 'cardio', 'kg', true)).toBe(w);
    const c = newCardioExercise('Bike');
    const typed = { ...c, intervals: [{ id: 'i', duration: '5', value: '' }] };
    expect(isFresh(c)).toBe(true);
    expect(changeType(typed, 'weights', 'kg', true)).toBe(typed);
  });
});
