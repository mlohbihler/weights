/**
 * Immutable edits to a WorkoutDraft, used by the editor. Each returns a new draft
 * (unchanged parts are shared). Removals also return `restore`, which puts the removed
 * item back into a later draft (for Undo), at its old position if that still exists.
 */
import type {
  CardioExerciseDraft,
  ExerciseDraft,
  IntervalDraft,
  SegmentDraft,
  SetDraft,
  SetExerciseDraft,
  WeightExerciseDraft,
  WorkoutDraft,
} from './draft';
import { formatDuration, parseAmount, parseDuration, parseHiitEffort, parseReps } from './parse';
import type { ExerciseType, HiitMeasure, Interval, Unit } from './types';
import { nameKey } from './validate';
import {
  copyExercisesFrom,
  newCardioExercise,
  newHiitExercise,
  newInterval,
  newSegment,
  newWeightExercise,
  recordSetEntry,
} from './draft';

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

/** Like mapExercise, for the types with sets (weights and HIIT; cardio is left alone). */
export function mapSetExercise(
  d: WorkoutDraft,
  exerciseId: string,
  fn: (e: SetExerciseDraft) => SetExerciseDraft,
): WorkoutDraft {
  return mapExercise(d, exerciseId, (e) => (e.type === 'cardio' ? e : fn(e)));
}

/** Whether a segment's fields are filled in validly for the exercise's type. */
export function segmentComplete(e: SetExerciseDraft, g: SegmentDraft): boolean {
  const first = e.type === 'hiit' ? parseHiitEffort(g.reps, g.distance ?? '') : parseReps(g.reps);
  return first !== null && parseAmount(g.weight) !== null;
}

export function mapSet(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  fn: (s: SetDraft) => SetDraft,
): WorkoutDraft {
  return mapSetExercise(d, exerciseId, (e) => ({
    ...e,
    sets: e.sets.map((s) => (s.id === setId ? fn(s) : s)),
  }));
}

export function addExercise(d: WorkoutDraft, exercise: ExerciseDraft): WorkoutDraft {
  return { ...d, exercises: [...d.exercises, exercise] };
}

export function addSet(d: WorkoutDraft, exerciseId: string, set: SetDraft): WorkoutDraft {
  return mapSetExercise(d, exerciseId, (e) => ({ ...e, sets: [...e.sets, set] }));
}

/**
 * + drop: adds a segment to a set, with `reps` filled in (the Reps in a new drop setting;
 * 0 leaves them empty) and the weight of the segment above, ready to step down with −.
 * Pre-filled values aren't an entry, so they don't record the set's end time (see
 * recordSetEntry).
 */
export function addSegment(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  reps = 0,
): WorkoutDraft {
  return mapSet(d, exerciseId, setId, (s) => ({
    ...s,
    segments: [
      ...s.segments,
      newSegment(reps > 0 ? String(reps) : '', s.segments[s.segments.length - 1]?.weight ?? ''),
    ],
  }));
}

/**
 * Typing into a segment field. The first reps entry in a set records the set's end time
 * (recordSetEntry). Weight changes don't: the weight is usually adjusted while setting
 * up, before lifting, so it says nothing about when the set was done.
 */
export function editSegment(
  d: WorkoutDraft,
  exerciseId: string,
  setId: string,
  segmentId: string,
  field: 'reps' | 'weight' | 'distance',
  value: string,
  now: number,
): WorkoutDraft {
  return mapSet(d, exerciseId, setId, (s) => {
    const edited = {
      ...s,
      segments: s.segments.map((g): SegmentDraft =>
        g.id === segmentId ? { ...g, [field]: value } : g,
      ),
    };
    // A HIIT distance is an entry like its time (reps); the level, like weight, isn't.
    return field === 'weight' ? edited : recordSetEntry(edited, now);
  });
}

/** Another exercise in the workout with this one's name, if any. A workout has each only once. */
export function findSameName(d: WorkoutDraft, exerciseId: string): ExerciseDraft | undefined {
  const key = nameKey(d.exercises.find((e) => e.id === exerciseId)?.name ?? '');
  return key ? d.exercises.find((e) => e.id !== exerciseId && nameKey(e.name) === key) : undefined;
}

/**
 * Called when the user finishes naming an exercise. If the workout already has one with
 * that name, undoes the duplicate and returns the existing one:
 * - a new exercise with nothing in it is removed;
 * - a new exercise with sets that fit the existing one (same type, unit or time/distance)
 *   gives them to it, in the order they were started, and is removed (`merged`);
 * - otherwise it goes back to `previousName`, so nothing is lost.
 * Returns null if the name is fine, or wasn't changed.
 */
export function resolveDuplicate(
  d: WorkoutDraft,
  exerciseId: string,
  previousName: string,
): {
  draft: WorkoutDraft;
  existing: ExerciseDraft;
  removed: boolean;
  merged: boolean;
} | null {
  const exercise = d.exercises.find((e) => e.id === exerciseId);
  const existing = findSameName(d, exerciseId);
  if (!exercise || !existing || nameKey(exercise.name) === nameKey(previousName)) return null;
  const isNew = !nameKey(previousName);
  if (isNew && isFresh(exercise)) {
    return { draft: removeExercise(d, exerciseId).draft, existing, removed: true, merged: false };
  }
  if (isNew && fitsInto(exercise, existing)) {
    const moved = exercise.type === 'cardio' ? [] : exercise.sets;
    const draft = mapSetExercise(removeExercise(d, exerciseId).draft, existing.id, (e) => ({
      ...e,
      closed: false,
      sets: [...e.sets, ...moved].sort((a, b) => a.startedAt - b.startedAt),
    }));
    return { draft, existing, removed: true, merged: true };
  }
  return {
    draft: mapExercise(d, exerciseId, (e) => ({ ...e, name: previousName })),
    existing,
    removed: false,
    merged: false,
  };
}

/** Whether an exercise's sets mean the same in `target` (same type, unit or time/distance). */
function fitsInto(e: ExerciseDraft, target: ExerciseDraft): boolean {
  if (e.type === 'weights' && target.type === 'weights') return e.unit === target.unit;
  if (e.type === 'hiit' && target.type === 'hiit') return e.measure === target.measure;
  return false;
}

/** An untouched exercise needn't come back if its name has been added again meanwhile. */
function isReplaced(d: WorkoutDraft, removed: ExerciseDraft): boolean {
  const key = nameKey(removed.name);
  return key !== '' && isFresh(removed) && d.exercises.some((e) => nameKey(e.name) === key);
}

export function removeExercise(d: WorkoutDraft, exerciseId: string): Removal {
  const index = d.exercises.findIndex((e) => e.id === exerciseId);
  const removed = d.exercises[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: { ...d, exercises: d.exercises.filter((e) => e.id !== exerciseId) },
    restore: (c) =>
      c.exercises.some((e) => e.id === exerciseId) || isReplaced(c, removed)
        ? c
        : { ...c, exercises: insertAt(c.exercises, Math.min(index, c.exercises.length), removed) },
  };
}

export function removeSet(d: WorkoutDraft, exerciseId: string, setId: string): Removal {
  const exercise = d.exercises.find((e) => e.id === exerciseId);
  if (!exercise || exercise.type === 'cardio') return { draft: d, restore: (c) => c };
  const index = exercise.sets.findIndex((s) => s.id === setId);
  const removed = exercise.sets[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: mapSetExercise(d, exerciseId, (e) => ({
      ...e,
      sets: e.sets.filter((s) => s.id !== setId),
    })),
    restore: (c) =>
      mapSetExercise(c, exerciseId, (e) =>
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
  const set =
    exercise && exercise.type !== 'cardio' ? exercise.sets.find((s) => s.id === setId) : undefined;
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

/** Like mapExercise, for cardio exercises only. */
export function mapCardioExercise(
  d: WorkoutDraft,
  exerciseId: string,
  fn: (e: CardioExerciseDraft) => CardioExerciseDraft,
): WorkoutDraft {
  return mapExercise(d, exerciseId, (e) => (e.type === 'cardio' ? fn(e) : e));
}

/** Like mapCardioExercise, for changes the user makes: rows filled in from last time now count. */
function enterCardio(
  d: WorkoutDraft,
  exerciseId: string,
  fn: (e: CardioExerciseDraft) => CardioExerciseDraft,
): WorkoutDraft {
  return mapCardioExercise(d, exerciseId, (e) => fn(confirmed(e)));
}

function confirmed(e: CardioExerciseDraft): CardioExerciseDraft {
  if (!e.prefilled) return e;
  const next = { ...e };
  delete next.prefilled;
  return next;
}

/**
 * Fills a cardio exercise nothing has been entered into with `last`, its rows last time
 * (from findLastCardio), marked `prefilled`. With no last time, takes back an earlier fill,
 * which was for another name or location.
 */
export function prefillCardio(
  e: CardioExerciseDraft,
  last: readonly Interval[] | undefined,
): CardioExerciseDraft {
  if (e.closed || !isFresh(e)) return e;
  if (last?.length) {
    const intervals = last.map((r, i) => {
      const row = newInterval(formatDuration(r.seconds), String(r.value));
      // Same ids where there are rows already, so a field being used keeps its focus.
      return { ...row, id: e.intervals[i]?.id ?? row.id };
    });
    return { ...e, prefilled: true, intervals };
  }
  return e.prefilled ? { ...confirmed(e), intervals: [newInterval()] } : e;
}

/**
 * + drop on a cardio exercise: adds a row (cardio is one set, its rows a time at a level
 * and then drops), with the level of the row above filled in.
 */
export function addInterval(d: WorkoutDraft, exerciseId: string): WorkoutDraft {
  return enterCardio(d, exerciseId, (e) => ({
    ...e,
    intervals: [...e.intervals, newInterval('', e.intervals[e.intervals.length - 1]?.value ?? '')],
  }));
}

export function editInterval(
  d: WorkoutDraft,
  exerciseId: string,
  intervalId: string,
  field: 'duration' | 'value',
  value: string,
): WorkoutDraft {
  return enterCardio(d, exerciseId, (e) => ({
    ...e,
    intervals: e.intervals.map((i): IntervalDraft =>
      i.id === intervalId ? { ...i, [field]: value } : i,
    ),
  }));
}

export function removeInterval(d: WorkoutDraft, exerciseId: string, intervalId: string): Removal {
  const exercise = d.exercises.find((e) => e.id === exerciseId);
  if (exercise?.type !== 'cardio') return { draft: d, restore: (c) => c };
  const index = exercise.intervals.findIndex((i) => i.id === intervalId);
  const removed = exercise.intervals[index];
  if (!removed) return { draft: d, restore: (c) => c };
  return {
    draft: enterCardio(d, exerciseId, (e) => ({
      ...e,
      intervals: e.intervals.filter((i) => i.id !== intervalId),
    })),
    restore: (c) =>
      mapCardioExercise(c, exerciseId, (e) =>
        e.intervals.some((i) => i.id === intervalId)
          ? e
          : {
              ...e,
              intervals: insertAt(e.intervals, Math.min(index, e.intervals.length), removed),
            },
      ),
  };
}

/** Nothing has been entered into the exercise's sets or intervals yet (see `prefilled`). */
export function isFresh(e: ExerciseDraft): boolean {
  return e.type !== 'cardio'
    ? e.sets.length === 0
    : e.prefilled === true || e.intervals.every((i) => !i.duration.trim() && !i.value.trim());
}

/** A copy from the last workout that nothing has been entered into yet (see `planned`). */
export function isUntouchedCopy(e: ExerciseDraft): boolean {
  return e.planned === true && isFresh(e);
}

/**
 * Removes the copied exercises that are still untouched, for a workout that turns out
 * different from the last one. Anything with entries stays. `restore` puts back the ones
 * that are missing, at their old positions.
 */
export function removeCopies(d: WorkoutDraft): Removal {
  const removed = d.exercises
    .map((exercise, index) => ({ exercise, index }))
    .filter(({ exercise }) => isUntouchedCopy(exercise));
  if (removed.length === 0) return { draft: d, restore: (c) => c };
  return {
    draft: { ...d, exercises: d.exercises.filter((e) => !isUntouchedCopy(e)) },
    restore: (c) => {
      let exercises = c.exercises;
      // In ascending order, so each lands where it was relative to the ones before it.
      for (const { exercise, index } of removed) {
        if (exercises.some((e) => e.id === exercise.id) || isReplaced(c, exercise)) continue;
        exercises = insertAt(exercises, Math.min(index, exercises.length), exercise);
      }
      return exercises === c.exercises ? c : { ...c, exercises };
    },
  };
}

/**
 * Moves a new workout to another location's exercises: untouched copies give way to copies
 * from `previous`, the last workout there (none if there isn't one). Anything entered or
 * added by hand stays, first, and isn't copied again.
 */
export function replaceCopies(
  d: WorkoutDraft,
  previous: Parameters<typeof copyExercisesFrom>[1],
): WorkoutDraft {
  const kept = d.exercises.filter((e) => !isUntouchedCopy(e));
  const names = new Set(kept.map((e) => nameKey(e.name)));
  const empty: WorkoutDraft = { ...d, exercises: [] };
  delete empty.copiedFrom;
  const copied = copyExercisesFrom(empty, previous);
  return {
    ...copied,
    exercises: [...kept, ...copied.exercises.filter((e) => !names.has(nameKey(e.name)))],
  };
}

/**
 * Switches an exercise between weights and cardio, keeping its id, name and whether it is
 * a copy or closed. Only for fresh exercises (see isFresh); otherwise returns it unchanged, so
 * entered data is never thrown away. `chosen` marks a switch the user made (rather than a
 * default).
 */
export function changeType(
  e: ExerciseDraft,
  type: ExerciseType,
  unit: Unit,
  chosen: boolean,
  measure: HiitMeasure = 'time',
): ExerciseDraft {
  if (e.type === type || !isFresh(e))
    return chosen && e.type === type ? { ...e, typeChosen: true } : e;
  const next =
    type === 'weights'
      ? newWeightExercise(unit, e.name)
      : type === 'hiit'
        ? newHiitExercise(measure, e.name)
        : newCardioExercise(e.name);
  return {
    ...next,
    id: e.id,
    ...(chosen || e.typeChosen ? { typeChosen: true } : {}),
    ...(e.planned ? { planned: true } : {}),
    ...(e.closed ? { closed: true } : {}),
  };
}

/**
 * Finishes a set (End set, Done): it gets `done`, and an end time of `now` if none was
 * recorded yet, which happens when its pre-filled reps and weight were used as they were.
 * Returns null for a set that can't be finished because a reps or weight value is
 * missing or invalid, since it would never be saved.
 */
export function finishSet(
  s: SetDraft,
  now: number,
  /** Whether a segment is filled in; weights' reps and weight by default. */
  isComplete: (g: SegmentDraft) => boolean = (g) =>
    parseReps(g.reps) !== null && parseAmount(g.weight) !== null,
): SetDraft | null {
  if (s.endedAt !== undefined) return { ...s, done: true };
  const complete = s.segments.every(isComplete);
  return complete ? { ...s, endedAt: now, done: true } : null;
}

/**
 * Done: closes an exercise to a compact summary and finishes its latest set (finishSet).
 * Cardio rows filled in from last time count from here on, being done as they were.
 * Rows that can't be saved (a started set missing reps or weight, a blank interval) are
 * dropped.
 */
export function closeExercise(d: WorkoutDraft, exerciseId: string, now: number): WorkoutDraft {
  return mapExercise(d, exerciseId, (e) => {
    if (e.type === 'cardio') {
      // Only rows that can be saved (a time and a level), as unfinished sets go for weights.
      return {
        ...confirmed(e),
        closed: true,
        intervals: e.intervals.filter(
          (i) => parseDuration(i.duration) !== null && parseAmount(i.value) !== null,
        ),
      };
    }
    const sets = e.sets
      .map((s) => finishSet(s, now, (g) => segmentComplete(e, g)))
      .filter((s): s is SetDraft => s !== null);
    return {
      ...e,
      closed: true,
      sets,
    };
  });
}

/**
 * Finishes every set still being entered whose fields are all filled in (finishSet), for
 * End workout and leaving the workout: a set done as it was pre-filled has no end time
 * yet, and would otherwise never be saved. Sets missing a value are left as they are.
 */
export function finishOpenSets(d: WorkoutDraft, now: number): WorkoutDraft {
  return {
    ...d,
    exercises: d.exercises.map((e) =>
      e.type === 'cardio' || e.sets.every((s) => s.done)
        ? e
        : {
            ...e,
            sets: e.sets.map((s) =>
              s.done ? s : (finishSet(s, now, (g) => segmentComplete(e, g)) ?? s),
            ),
          },
    ),
  };
}

/** Reopens a closed exercise. Its sets stay finished until a new one is started or edited. */
export function openExercise(d: WorkoutDraft, exerciseId: string): WorkoutDraft {
  return mapExercise(d, exerciseId, (e) =>
    // Cardio always shows its set's first row, even if Done dropped it as blank.
    e.type === 'cardio' && e.intervals.length === 0
      ? { ...e, closed: false, intervals: [newInterval()] }
      : { ...e, closed: false },
  );
}

/**
 * End set: finishes the latest set (finishSet), so it shows as a compact line and Start set
 * comes next. A latest set that can't be saved (reps or weight missing) is dropped.
 */
export function endLatestSet(d: WorkoutDraft, exerciseId: string, now: number): WorkoutDraft {
  return mapSetExercise(d, exerciseId, (e) => {
    const last = e.sets[e.sets.length - 1];
    if (!last) return e;
    const finished = finishSet(last, now, (g) => segmentComplete(e, g));
    return { ...e, sets: [...e.sets.slice(0, -1), ...(finished ? [finished] : [])] };
  });
}
