import { describe, expect, it } from 'vitest';
import type { WorkoutDraft } from '../../src/model/draft';
import { newWeightExercise, startSet } from '../../src/model/draft';
import {
  addExercise,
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
