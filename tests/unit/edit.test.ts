import { describe, expect, it } from 'vitest';
import type { ExerciseDraft, SetDraft, WorkoutDraft } from '../../src/model/draft';
import {
  copyExercisesFrom,
  newCardioExercise,
  newWeightExercise,
  startSet,
} from '../../src/model/draft';
import {
  addExercise,
  addInterval,
  changeType,
  editInterval,
  isFresh,
  isUntouchedCopy,
  mapExercise,
  closeExercise,
  endLatestSet,
  finishOpenSets,
  finishSet,
  openExercise,
  removeCopies,
  removeInterval,
  addSegment,
  addSet,
  editSegment,
  removeExercise,
  removeSegment,
  removeSet,
  resolveDuplicate,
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

  it('adds a drop with the given reps and the weight above; pre-fills are not an entry', () => {
    const d = addSegment(withSets(), 'e', 's2', 3);
    expect(sets(d)[1]?.segments).toHaveLength(2);
    expect(sets(d)[1]?.segments[1]).toMatchObject({ reps: '3', weight: '100' });
    expect(sets(d)[1]).not.toHaveProperty('endedAt');
    // 0 (the "Leave empty" setting) leaves the reps empty.
    const empty = addSegment(withSets(), 'e', 's2', 0);
    expect(sets(empty)[1]?.segments[1]).toMatchObject({ reps: '', weight: '100' });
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

describe('exercises copied from the last workout', () => {
  const copied = () =>
    copyExercisesFrom(base(), {
      date: '2026-11-25',
      exercises: [
        { id: 'a', name: 'Squat', type: 'weights', unit: 'kg', sets: [] },
        { id: 'b', name: 'Bike', type: 'cardio', metric: 'level', intervals: [] },
        { id: 'c', name: 'Curl', type: 'weights', unit: 'kg', sets: [] },
      ],
    });
  const names = (d: WorkoutDraft) => d.exercises.map((e) => e.name);

  it('a copy is untouched until something is entered into it', () => {
    const d = copied();
    const [squat, bike] = d.exercises;
    expect(d.exercises.every(isUntouchedCopy)).toBe(true);
    const started = addSet(d, squat?.id ?? '', startSet(0, '100'));
    expect(started.exercises.map(isUntouchedCopy)).toEqual([false, true, true]);
    const intervalId = bike?.type === 'cardio' ? (bike.intervals[0]?.id ?? '') : '';
    const typed = editInterval(d, bike?.id ?? '', intervalId, 'value', '8');
    expect(typed.exercises.map(isUntouchedCopy)).toEqual([true, false, true]);
    expect(isUntouchedCopy(newWeightExercise('kg', 'Row'))).toBe(false);
  });

  it('changing the type of a copy keeps it a copy', () => {
    const [squat] = copied().exercises;
    if (!squat) throw new Error('no copy');
    expect(changeType(squat, 'cardio', 'kg', false)).toMatchObject({
      type: 'cardio',
      planned: true,
    });
    expect(changeType(squat, 'cardio', 'kg', true)).toMatchObject({
      typeChosen: true,
      planned: true,
    });
  });

  it('Clear removes only the untouched copies, and Undo puts them back in place', () => {
    let d = copied();
    d = addSet(d, d.exercises[0]?.id ?? '', startSet(0, '100'));
    d = addExercise(d, { ...newWeightExercise('kg', 'Row'), id: 'row' });
    const { draft, restore } = removeCopies(d);
    expect(names(draft)).toEqual(['Squat', 'Row']);
    const restored = restore(draft);
    expect(names(restored)).toEqual(['Squat', 'Bike', 'Curl', 'Row']);
    expect(restore(restored)).toBe(restored);
  });

  it('Clear with no untouched copies changes nothing', () => {
    const d = withSets();
    const { draft, restore } = removeCopies(d);
    expect(draft).toBe(d);
    expect(restore(d)).toBe(d);
  });
});

describe('closing an exercise (Done)', () => {
  it('finishes the latest set and drops started sets with nothing entered', () => {
    let d = withSets(); // s1 and s2 started, neither with reps yet
    d = editSegment(d, 'e', 's1', sets(d)[0]?.segments[0]?.id ?? '', 'reps', '8', 1500);
    const closed = closeExercise(d, 'e', 9_000);
    expect(closed.exercises[0]).toMatchObject({ closed: true });
    expect(sets(closed).map((s) => [s.id, s.done])).toEqual([['s1', true]]);
    expect(openExercise(closed, 'e').exercises[0]).toMatchObject({ closed: false });
  });

  it('keeps only the cardio rows that can be saved (a time and a level)', () => {
    let d = addExercise(base(), { ...newCardioExercise('Bike'), id: 'c' });
    const rows = () => (d.exercises[0]?.type === 'cardio' ? d.exercises[0].intervals : []);
    d = editInterval(d, 'c', rows()[0]?.id ?? '', 'duration', '5:00');
    d = editInterval(d, 'c', rows()[0]?.id ?? '', 'value', '10');
    d = addInterval(d, 'c'); // a drop with only its pre-filled level
    d = addInterval(d, 'c');
    d = editInterval(d, 'c', rows()[2]?.id ?? '', 'duration', '2:00');
    d = editInterval(d, 'c', rows()[2]?.id ?? '', 'value', '');
    const closed = closeExercise(d, 'c', 9_000).exercises[0];
    expect(closed?.type === 'cardio' && closed.intervals.map((i) => i.duration)).toEqual(['5:00']);
  });
});

describe('finishOpenSets', () => {
  it('finishes sets done as they were filled in, and leaves ones missing a value', () => {
    let d = withSets(); // s1 and s2 started at 100 kg, no reps
    const firstSegment = sets(d)[0]?.segments[0]?.id ?? '';
    d = mapExercise(d, 'e', (e) =>
      e.type === 'cardio'
        ? e
        : {
            ...e,
            sets: e.sets.map((s) => ({
              ...s,
              segments: s.segments.map((g) => (g.id === firstSegment ? { ...g, reps: '12' } : g)),
            })),
          },
    );
    const finished = sets(finishOpenSets(d, 9_000));
    expect(finished[0]).toMatchObject({ id: 's1', endedAt: 9_000, done: true });
    expect(finished[1]?.endedAt).toBeUndefined(); // no reps: can't be saved, left to fix
    expect(finished[1]?.done).toBeUndefined();
  });
});

describe('endLatestSet', () => {
  it('finishes the latest set once it has reps, and drops it if it has none', () => {
    let d = withSets(); // s1 and s2 started, no reps yet
    expect(sets(endLatestSet(d, 'e', 9_000)).map((s) => s.id)).toEqual(['s1']);
    d = editSegment(d, 'e', 's2', sets(d)[1]?.segments[0]?.id ?? '', 'reps', '8', 2500);
    expect(sets(endLatestSet(d, 'e', 9_000)).map((s) => [s.id, s.done])).toEqual([
      ['s1', undefined],
      ['s2', true],
    ]);
    expect(endLatestSet(base(), 'e', 9_000)).toEqual(base());
  });
});

describe('finishSet', () => {
  it('records the end time of a set used as it was filled in', () => {
    expect(finishSet({ ...startSet(1000, '100', '8'), id: 's' }, 5000)).toMatchObject({
      endedAt: 5000,
      done: true,
    });
    const entered = { ...startSet(1000, '100', '8'), id: 's', endedAt: 2000 };
    expect(finishSet(entered, 5000)).toMatchObject({ endedAt: 2000, done: true });
    expect(finishSet({ ...startSet(1000, '100'), id: 's' }, 5000)).toBeNull();
  });
});

describe('resolveDuplicate', () => {
  const named = (id: string, name: string, sets: SetDraft[] = []): ExerciseDraft => ({
    ...newWeightExercise('kg', name),
    id,
    sets,
  });
  const workout = (...exercises: ExerciseDraft[]): WorkoutDraft => ({
    id: 'w',
    date: '2026-12-16',
    startTime: '18:00',
    endTime: '',
    exercises,
  });
  const names = (d?: WorkoutDraft) => d?.exercises.map((e) => e.name);

  it('removes a new, empty exercise', () => {
    const r = resolveDuplicate(workout(named('a', 'Row'), named('b', ' row ')), 'b', '');
    expect(r).toMatchObject({ removed: true, existing: { id: 'a' } });
    expect(names(r?.draft)).toEqual(['Row']);
  });

  it("gives a new exercise's sets to the existing one, in the order they were started", () => {
    const a = named('a', 'Row', [{ ...startSet(3000), id: 'later' }]);
    const b = named('b', 'Row', [{ ...startSet(1000), id: 'earlier' }]);
    const r = resolveDuplicate(workout(a, b), 'b', '');
    expect(r).toMatchObject({ removed: true, merged: true, existing: { id: 'a' } });
    const kept = r?.draft.exercises;
    expect(kept?.map((e) => e.name)).toEqual(['Row']);
    expect(kept?.[0]?.type !== 'cardio' && kept?.[0]?.sets.map((s) => s.id)).toEqual([
      'earlier',
      'later',
    ]);
  });

  it('keeps sets that would mean something else, or an earlier name: the old name comes back', () => {
    const lb = { ...named('b', 'Row', [startSet(1)]), unit: 'lb' as const };
    expect(names(resolveDuplicate(workout(named('a', 'Row'), lb), 'b', '')?.draft)).toEqual([
      'Row',
      '',
    ]);
    const renamed = workout(named('a', 'Row'), named('b', 'Row'));
    expect(names(resolveDuplicate(renamed, 'b', 'Curl')?.draft)).toEqual(['Row', 'Curl']);
  });

  it('allows unique and empty names, and leaves an unchanged name alone', () => {
    const d = workout(named('a', 'Row'), named('b', 'Row'), named('c', ''), named('d', ''));
    expect(resolveDuplicate(d, 'b', 'Row')).toBeNull(); // saved before duplicates were stopped
    expect(resolveDuplicate(d, 'c', 'Curl')).toBeNull();
    expect(resolveDuplicate(workout(named('a', 'Row'), named('b', 'Rows')), 'b', '')).toBeNull();
  });

  it('Undo of a removal does not bring back an untouched exercise added again since', () => {
    const { draft, restore } = removeExercise(workout(named('a', 'Row')), 'a');
    expect(names(restore(draft))).toEqual(['Row']);
    expect(names(restore({ ...draft, exercises: [named('b', 'Row')] }))).toEqual(['Row']);
  });
});
