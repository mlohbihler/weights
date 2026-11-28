/**
 * Immutable edits to a WorkoutDraft, used by the editor. Each returns a new draft
 * (unchanged parts are shared). Removals also return `restore`, which puts the removed
 * item back into a later draft (for Undo), at its old position if that still exists.
 */
import type {
  ExerciseDraft,
  SegmentDraft,
  SetDraft,
  WeightExerciseDraft,
  WorkoutDraft,
} from './draft';
import { newSegment, recordSetEntry } from './draft';

export type Restore = (current: WorkoutDraft) => WorkoutDraft;
export interface Removal {
  draft: WorkoutDraft;
  restore: Restore;
}

const insertAt = <T>(list: readonly T[], index: number, item: T): T[] => [
  ...list.slice(0, index),
  item,
  ...list.slice(index),
];

export function mapExercise(
  d: WorkoutDraft,
  exerciseId: string,
  fn: (e: ExerciseDraft) => ExerciseDraft,
): WorkoutDraft {
  return { ...d, exercises: d.exercises.map((e) => (e.id === exerciseId ? fn(e) : e)) };
}

/** Like mapExercise, for weights exercises only (others are left alone). */
export function mapWeightExercise(
  d: WorkoutDraft,
  exerciseId: string,
  fn: (e: WeightExerciseDraft) => WeightExerciseDraft,
): WorkoutDraft {
  return mapExercise(d, exerciseId, (e) => (e.type === 'weights' ? fn(e) : e));
}

export function mapSet(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  fn: (s: SetDraft) => SetDraft,
): WorkoutDraft {
  return mapWeightExercise(d, exerciseId, (e) => ({
    ...e,
    sets: e.sets.map((s) => (s.id === setId ? fn(s) : s)),
  }));
}

export function addExercise(d: WorkoutDraft, exercise: ExerciseDraft): WorkoutDraft {
  return { ...d, exercises: [...d.exercises, exercise] };
}

export function addSet(d: WorkoutDraft, exerciseId: string, set: SetDraft): WorkoutDraft {
  return mapWeightExercise(d, exerciseId, (e) => ({ ...e, sets: [...e.sets, set] }));
}

/** + drop: adds an empty segment to a set. */
export function addSegment(d: WorkoutDraft, exerciseId: string, setId: string): WorkoutDraft {
  return mapSet(d, exerciseId, setId, (s) => ({ ...s, segments: [...s.segments, newSegment()] }));
}

/**
 * Typing into a segment field. The first entry in a set also records the set's end
 * time (recordSetEntry).
 */
export function editSegment(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  segmentId: string,
  field: 'reps' | 'weight',
  value: string,
  now: number,
): WorkoutDraft {
  return mapSet(d, exerciseId, setId, (s) =>
    recordSetEntry(
      {
        ...s,
        segments: s.segments.map((g): SegmentDraft =>
          g.id === segmentId ? { ...g, [field]: value } : g,
        ),
      },
      now,
    ),
  );
}

export function removeExercise(d: WorkoutDraft, exerciseId: string): Removal {
  const index = d.exercises.findIndex((e) => e.id === exerciseId);
  const removed = d.exercises[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: { ...d, exercises: d.exercises.filter((e) => e.id !== exerciseId) },
    restore: (c) =>
      c.exercises.some((e) => e.id === exerciseId)
        ? c
        : { ...c, exercises: insertAt(c.exercises, Math.min(index, c.exercises.length), removed) },
  };
}

export function removeSet(d: WorkoutDraft, exerciseId: string, setId: string): Removal {
  const exercise = d.exercises.find((e) => e.id === exerciseId);
  if (exercise?.type !== 'weights') return { draft: d, restore: (c) => c };
  const index = exercise.sets.findIndex((s) => s.id === setId);
  const removed = exercise.sets[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: mapWeightExercise(d, exerciseId, (e) => ({
      ...e,
      sets: e.sets.filter((s) => s.id !== setId),
    })),
    restore: (c) =>
      mapWeightExercise(c, exerciseId, (e) =>
        e.sets.some((s) => s.id === setId)
          ? e
          : { ...e, sets: insertAt(e.sets, Math.min(index, e.sets.length), removed) },
      ),
  };
}

/** Removes one segment of a drop set. Removing a set's only segment removes the set. */
export function removeSegment(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  segmentId: string,
): Removal {
  const exercise = d.exercises.find((e) => e.id === exerciseId);
  const set = exercise?.type === 'weights' ? exercise.sets.find((s) => s.id === setId) : undefined;
  if (!set) return { draft: d, restore: (c) => c };
  if (set.segments.length <= 1) return removeSet(d, exerciseId, setId);
  const index = set.segments.findIndex((g) => g.id === segmentId);
  const removed = set.segments[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: mapSet(d, exerciseId, setId, (s) => ({
      ...s,
      segments: s.segments.filter((g) => g.id !== segmentId),
    })),
    restore: (c) =>
      mapSet(c, exerciseId, setId, (s) =>
        s.segments.some((g) => g.id === segmentId)
          ? s
          : { ...s, segments: insertAt(s.segments, Math.min(index, s.segments.length), removed) },
      ),
  };
}
