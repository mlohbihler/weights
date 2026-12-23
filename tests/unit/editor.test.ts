import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openWeightsDb, type Db } from '../../src/db/schema';
import { getWorkout } from '../../src/db/workouts';
import type { WorkoutDraft } from '../../src/model/draft';
import { copyExercisesFrom, newWeightExercise, startSet } from '../../src/model/draft';
import { addExercise, addSet, editSegment, mapExercise } from '../../src/model/edit';
import { activeEditorCount, createEditor } from '../../src/state/editor';

let db: Db;
beforeEach(async () => {
  db = await openWeightsDb(`test-${crypto.randomUUID()}`);
});

const empty = (): WorkoutDraft => ({
  id: 'w',
  date: '2026-11-27',
  startTime: '18:00',
  endTime: '',
  exercises: [],
});

describe('editor autosave', () => {
  it('saves nothing until there is a named exercise, then saves once and reports it', async () => {
    const onFirstSave = vi.fn();
    const ed = createEditor(db, empty(), { existing: false, onFirstSave });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg'), id: 'e' }));
    await ed.flush();
    expect(ed.status.value).toBe('new');
    expect(await getWorkout(db, 'w')).toBeUndefined();

    ed.update((d) => mapExercise(d, 'e', (e) => ({ ...e, name: 'Squat' })));
    await ed.flush();
    expect(ed.status.value).toBe('saved');
    expect(ed.persisted.value).toBe(true);
    expect((await getWorkout(db, 'w'))?.exercises[0]?.name).toBe('Squat');
    expect(onFirstSave).toHaveBeenCalledWith('w');

    await ed.flush();
    expect(onFirstSave).toHaveBeenCalledTimes(1);
    await ed.dispose();
  });

  it('a new workout of copied exercises is saved once something is entered', async () => {
    const onFirstSave = vi.fn();
    const draft = copyExercisesFrom(empty(), {
      date: '2026-11-25',
      exercises: [
        { id: 'a', name: 'Squat', type: 'weights', unit: 'kg', sets: [] },
        { id: 'b', name: 'Bike', type: 'cardio', metric: 'level', intervals: [] },
      ],
    });
    const ed = createEditor(db, draft, { existing: false, onFirstSave });
    await ed.flush();
    expect(ed.status.value).toBe('new');
    expect(await getWorkout(db, 'w')).toBeUndefined();

    ed.update((d) => addSet(d, d.exercises[0]?.id ?? '', startSet(1000, '100')));
    await ed.flush();
    expect(ed.status.value).toBe('saved');
    expect((await getWorkout(db, 'w'))?.exercises.map((e) => e.name)).toEqual(['Squat', 'Bike']);
    expect(onFirstSave).toHaveBeenCalledWith('w');
    await ed.dispose();
  });

  it('debounces edits into one save', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const ed = createEditor(db, empty(), { existing: false, debounceMs: 300 });
      ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
      ed.update((d) => addSet(d, 'e', { ...startSet(1, '100'), id: 's' }));
      const seg = (() => {
        const e = ed.draft.value.exercises[0];
        return e?.type === 'weights' ? (e.sets[0]?.segments[0]?.id ?? '') : '';
      })();
      ed.update((d) => editSegment(d, 'e', 's', seg, 'reps', '8', 2));
      expect(await getWorkout(db, 'w')).toBeUndefined();
      vi.advanceTimersByTime(300);
      await ed.flush();
      const saved = await getWorkout(db, 'w');
      const ex = saved?.exercises[0];
      expect(ex?.type === 'weights' && ex.sets).toEqual([
        { startedAt: 1, endedAt: 2, segments: [{ reps: 8, weight: 100 }] },
      ]);
      await ed.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a saved workout stays saveable after its last exercise is removed', async () => {
    const ed = createEditor(db, empty(), { existing: false });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    await ed.flush();
    ed.update((d) => ({ ...d, exercises: [] }));
    await ed.flush();
    expect(ed.status.value).toBe('saved');
    expect((await getWorkout(db, 'w'))?.exercises).toEqual([]);
    await ed.dispose();
  });

  it('a saved workout reports incomplete when its draft becomes unsaveable', async () => {
    const ed = createEditor(db, empty(), { existing: false });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    await ed.flush();
    ed.update((d) => ({ ...d, date: '' }));
    await ed.flush();
    expect(ed.status.value).toBe('incomplete');
    expect((await getWorkout(db, 'w'))?.date).toBe('2026-11-27'); // last good save kept
    await ed.dispose();
  });

  it('a new workout with no named exercise is still not saved', async () => {
    const ed = createEditor(db, empty(), { existing: false });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', '  '), id: 'e' }));
    await ed.flush();
    expect(ed.status.value).toBe('new');
    expect(await getWorkout(db, 'w')).toBeUndefined();
    await ed.dispose();
  });

  it('an existing workout loaded with no exercises does not resave unchanged', async () => {
    await createEditor(db, empty(), { existing: false }).flush(); // nothing saved
    const ed = createEditor(db, empty(), { existing: true });
    await ed.flush();
    expect(ed.status.value).toBe('saved');
    expect(await getWorkout(db, 'w')).toBeUndefined();
    await ed.dispose();
  });

  it('dispose without saving drops pending edits (used before delete)', async () => {
    const ed = createEditor(db, empty(), { existing: false, debounceMs: 10_000 });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    await ed.dispose({ save: false });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Bench'), id: 'e2' }));
    await ed.flush();
    expect(await getWorkout(db, 'w')).toBeUndefined();
  });

  it('dispose saves a set done as it was filled in', async () => {
    const ed = createEditor(db, empty(), { existing: false, debounceMs: 10_000 });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    ed.update((d) => addSet(d, 'e', startSet(1000, '100', '12')));
    await ed.dispose();
    const saved = (await getWorkout(db, 'w'))?.exercises[0];
    expect(saved?.type === 'weights' && saved.sets.map((s) => s.segments)).toEqual([
      [{ reps: 12, weight: 100 }],
    ]);
  });

  it('keeps retrying a save that failed while leaving, until it works', async () => {
    const ed = createEditor(db, empty(), { existing: false, debounceMs: 10_000 });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    const transaction = db.transaction.bind(db);
    let failing = true;
    const spy = vi.spyOn(db, 'transaction').mockImplementation(((
      ...args: Parameters<Db['transaction']>
    ) => {
      if (failing) throw new Error('disk full');
      return transaction(...args);
    }) as Db['transaction']);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await ed.dispose();
      expect(ed.status.value).toBe('error');
      expect(activeEditorCount()).toBeGreaterThan(0);
      ed.update((d) => ({ ...d, startTime: '19:00' })); // closed: ignored
      failing = false;
      await vi.waitFor(() => expect(ed.status.value).toBe('saved'), { timeout: 4000 });
      expect((await getWorkout(db, 'w'))?.startTime).toBe('18:00');
    } finally {
      spy.mockRestore();
      error.mockRestore();
    }
  });

  it('dispose saves pending edits by default', async () => {
    const ed = createEditor(db, empty(), { existing: false, debounceMs: 10_000 });
    ed.update((d) => addExercise(d, { ...newWeightExercise('kg', 'Squat'), id: 'e' }));
    await ed.dispose();
    expect(await getWorkout(db, 'w')).toBeDefined();
  });
});
