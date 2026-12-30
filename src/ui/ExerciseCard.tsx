import { useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { findLastLevel, findLastUse, findMaxWeight, type MaxWeight } from '../db/workouts';
import {
  applyLastUse,
  chooseUnit,
  defaultSetDistance,
  defaultSetReps,
  defaultSetWeight,
  stepReps,
  stepWeight,
  type LastUse,
} from '../model/defaults';
import type { SegmentDraft, SetDraft, SetExerciseDraft } from '../model/draft';
import { startSet } from '../model/draft';
import {
  addSegment,
  closeExercise,
  editSegment,
  endLatestSet,
  mapSet,
  mapSetExercise,
  mapWeightExercise,
  segmentComplete,
  openExercise,
  removeExercise,
  removeSegment,
  removeSet,
} from '../model/edit';
import { formatDuration, parseHiitDistance, parseHiitTime } from '../model/parse';
import {
  formatMs,
  lastEndBefore,
  REST_TIMER_MAX_MS,
  restTimerSince,
  setTimings,
  type SetTiming,
} from '../model/setTiming';
import { clockTime } from '../model/time';
import type { ExerciseName, HiitMeasure, Unit } from '../model/types';
import { nameKey } from '../model/validate';
import type { Editor } from '../state/editor';
import { settings } from '../state/settings';
import { ClosedExercise } from './ClosedExercise';
import { Combobox } from './Combobox';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { Stepper } from './Stepper';
import { showToast } from './toastStore';
import { useLongPress } from './useLongPress';
import { TypeToggle } from './TypeToggle';

/** Wait this long after the name stops changing before looking up its last use. */
const LOOKUP_DELAY_MS = 400;

interface Props {
  editor: Editor;
  exercise: SetExerciseDraft;
  /** Known exercise names for the name combo box, most recent first. */
  names: readonly ExerciseName[];
  /** Refreshes `names` when the suggestions open. */
  onNamesOpen: () => void;
  /** A known name was picked from the suggestions. */
  onPickName: (name: ExerciseName) => void;
  /** The user finished editing the name, which was `previous` before. */
  onCommitName: (previous: string) => void;
}

export function ExerciseCard({
  editor,
  exercise: ex,
  names,
  onNamesOpen,
  onPickName,
  onCommitName,
}: Props) {
  const { id: workoutId, date, startTime, location } = editor.draft.value;
  /** Past weights are the location's own: another gym's machine isn't comparable. */
  const locationId = location?.id ?? '';
  /**
   * The last-use lookup for the current name and workout position, keyed so a stale
   * result (from before the name, date or start time changed) is never used.
   */
  const lookup = useRef<{ key: string; result: Promise<LastUse | undefined> } | null>(null);
  /** Same, for a HIIT exercise's last level (see lastLevel). */
  const levelLookup = useRef<{ key: string; result: Promise<number | undefined> } | null>(null);
  /** Start set is waiting for its lookups (see startNewSet). */
  const starting = useRef(false);
  /** Earlier sets reopened for a correction (see SetRow's editable). */
  const [reopened, setReopened] = useState<ReadonlySet<string>>(new Set());
  const key = nameKey(ex.name);
  const unstarted = ex.sets.length === 0;
  const lookupKey = `${key}|${locationId}|${date}|${startTime}|${workoutId}`;

  /**
   * How this exercise was done last time, cached per name, location and workout position. Reads the
   * live draft rather than this render's props, so a Start set tapped right after a name
   * is picked (before a re-render) still looks up the new name.
   */
  function lastUse(): Promise<LastUse | undefined> {
    const d = editor.draft.value;
    const current = d.exercises.find((x) => x.id === ex.id);
    const name = current ? nameKey(current.name) : '';
    if (!name) return Promise.resolve(undefined);
    const at = d.location?.id ?? '';
    const cacheKey = `${name}|${at}|${d.date}|${d.startTime}|${d.id}`;
    if (lookup.current?.key !== cacheKey) {
      const result = getDb()
        .then((db) => findLastUse(db, name, [d.date, d.startTime, d.id], at))
        .catch((e: unknown) => {
          console.error('Last-use lookup failed', e);
          return undefined;
        });
      lookup.current = { key: cacheKey, result };
    }
    return lookup.current.result;
  }

  /** The level a HIIT exercise started at last time, cached like lastUse. */
  function lastLevel(): Promise<number | undefined> {
    const d = editor.draft.value;
    const current = d.exercises.find((x) => x.id === ex.id);
    const name = current ? nameKey(current.name) : '';
    if (!name) return Promise.resolve(undefined);
    const at = d.location?.id ?? '';
    const cacheKey = `${name}|${at}|${d.date}|${d.startTime}|${d.id}`;
    if (levelLookup.current?.key !== cacheKey) {
      const result = getDb()
        .then((db) => findLastLevel(db, name, [d.date, d.startTime, d.id], at))
        .catch((e: unknown) => {
          console.error('Last-level lookup failed', e);
          return undefined;
        });
      levelLookup.current = { key: cacheKey, result };
    }
    return levelLookup.current.result;
  }

  // Once the name settles, apply last time's unit (the weight default is applied by
  // Start set, which waits for this same lookup if it is still running).
  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = setTimeout(() => {
      void lastUse().then((found) => {
        if (!live) return;
        editor.update((d) =>
          mapWeightExercise(d, ex.id, (e) => applyLastUse(e, found, settings.value.defaultUnit)),
        );
      });
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // lastUse is keyed by lookupKey, which covers everything it reads.
  }, [lookupKey, editor, ex.id]);

  /** Past weights under this name, shown until the first set starts. */
  const [history, setHistory] = useState<{
    key: string;
    max?: MaxWeight;
    last?: LastUse;
    lastLevel?: number;
  } | null>(null);
  const historyKey = `${lookupKey}|${ex.type}`;
  useEffect(() => {
    if (!key || !unstarted) return;
    let live = true;
    const timer = setTimeout(() => {
      // Together, so the line appears once, complete.
      const found =
        ex.type === 'hiit'
          ? lastLevel().then((level) => ({ lastLevel: level }))
          : Promise.all([getDb().then((db) => findMaxWeight(db, key, locationId)), lastUse()]).then(
              ([max, last]) => ({ max, last }),
            );
      found
        .then((values) => {
          if (live) setHistory({ key: historyKey, ...values });
        })
        .catch((e: unknown) => console.error('Max weight lookup failed', e));
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [historyKey, unstarted]);
  const shown = unstarted && history?.key === historyKey ? history : undefined;

  /**
   * Start set: records the start time at the tap, then (after the last-use lookup, which is
   * usually already done) applies the unit default and adds the set with its weight default
   * (for HIIT, the level: last time's for the first set).
   */
  async function startNewSet() {
    // A second tap while the lookups run would add a second set.
    if (starting.current) return;
    starting.current = true;
    try {
      await addNewSet();
    } finally {
      starting.current = false;
    }
  }

  async function addNewSet() {
    const now = Date.now();
    // Starting a set closes any earlier set reopened for a correction.
    setReopened(new Set());
    const isHiit = editor.draft.value.exercises.find((x) => x.id === ex.id)?.type === 'hiit';
    const [found, level] = await Promise.all([lastUse(), isHiit ? lastLevel() : undefined]);
    editor.update((d) =>
      mapSetExercise(d, ex.id, (e) => {
        const withUnit =
          e.type === 'weights' ? applyLastUse(e, found, settings.value.defaultUnit) : e;
        return {
          ...withUnit,
          // The set before is finished now, so it stays a compact line if it
          // becomes the latest again (e.g. the new one is removed).
          sets: [
            ...withUnit.sets.map((s) => (s.done ? s : { ...s, done: true })),
            startSet(
              now,
              defaultSetWeight(withUnit, found, level),
              // The Reps in a first set setting is for weights only.
              defaultSetReps(withUnit, e.type === 'weights' ? settings.value.firstSetReps : 0),
              defaultSetDistance(withUnit),
            ),
          ],
        };
      }),
    );
  }

  const first = ex.sets[0];
  const timings = setTimings(
    ex.sets,
    first && lastEndBefore(editor.draft.value.exercises, ex.id, first.startedAt),
  );
  /** Rest timer on Start set: this exercise's own, while the workout is going. */
  const restSince = editor.draft.value.endTime ? undefined : restTimerSince(ex);

  function remove() {
    const { draft, restore } = removeExercise(editor.draft.value, ex.id);
    editor.update(() => draft);
    showToast(`Removed ${ex.name.trim() || 'exercise'}`, {
      label: 'Undo',
      run: () => editor.update(restore),
    });
  }

  const latest = ex.sets[ex.sets.length - 1];
  /** The latest set is still being entered (not ended with End set or Done). */
  const latestOpen = latest !== undefined && !latest.done;

  /** Done: finish the latest set and close the exercise to a summary. */
  function done() {
    setReopened(new Set());
    editor.update((d) => closeExercise(d, ex.id, Date.now()));
    focusLater(`[data-exercise-id="${ex.id}"] .closed-head`);
  }

  if (ex.closed) {
    return (
      <ClosedExercise
        name={ex.name}
        summary={
          unstarted
            ? undefined
            : `${ex.sets.length} ${setWord(ex)}${ex.sets.length === 1 ? '' : 's'}`
        }
        onRemove={unstarted ? remove : undefined}
        onOpen={() => {
          editor.update((d) => openExercise(d, ex.id));
          focusLater(`[data-exercise-id="${ex.id}"] .start-set`);
        }}
      >
        {ex.sets.length > 0 && (
          <ol class="sets">
            {ex.sets.map((set, i) => (
              <li key={set.id} class="set compact with-rest">
                <span class="set-number">{i + 1}</span>
                <EditSetButton
                  set={set}
                  exercise={ex}
                  index={i}
                  onEdit={(keyboard) => {
                    // Open the exercise with this set ready to correct.
                    setReopened((r) => new Set(r).add(set.id));
                    editor.update((d) => openExercise(d, ex.id));
                    if (keyboard) focusSetReps(ex, i);
                  }}
                />
                <Rest ms={timings[i]?.restMs} />
              </li>
            ))}
          </ol>
        )}
      </ClosedExercise>
    );
  }

  return (
    <section class="exercise-card" aria-label={ex.name || 'New exercise'}>
      <div class="exercise-head">
        <Combobox
          class="name-field"
          label="Exercise name"
          placeholder="Exercise name"
          value={ex.name}
          names={names}
          onOpen={onNamesOpen}
          onInput={(name) =>
            editor.update((d) => mapSetExercise(d, ex.id, (x) => ({ ...x, name })))
          }
          onPick={onPickName}
          onCommit={onCommitName}
        />
        {ex.type === 'weights' ? (
          <select
            class="unit-select"
            aria-label="Unit"
            value={ex.unit}
            onChange={(e) => {
              const unit = e.currentTarget.value as Unit;
              editor.update((d) => mapWeightExercise(d, ex.id, (x) => chooseUnit(x, unit)));
            }}
          >
            <option value="kg">kg</option>
            <option value="lb">lb</option>
          </select>
        ) : (
          <select
            class="unit-select measure"
            aria-label="Time or distance"
            value={ex.measure}
            // Fixed once a set exists: switching would change what its entries mean.
            disabled={ex.sets.length > 0}
            onChange={(e) => {
              const measure = e.currentTarget.value as HiitMeasure;
              editor.update((d) =>
                mapSetExercise(d, ex.id, (x) =>
                  x.type === 'hiit' ? { ...x, measure, measureChosen: true } : x,
                ),
              );
            }}
          >
            <option value="time">time</option>
            <option value="distance">distance</option>
          </select>
        )}
        <button
          type="button"
          class="icon-button small"
          aria-label="Remove exercise"
          onClick={remove}
        >
          <Icon name="close" size={18} />
        </button>
      </div>
      <TypeToggle editor={editor} exercise={ex} />

      {ex.sets.length > 0 && (
        <ol class="sets">
          {ex.sets.map((set, i) => (
            <SetRow
              key={set.id}
              editor={editor}
              exercise={ex}
              set={set}
              index={i}
              previous={ex.sets[i - 1]}
              timing={timings[i] ?? {}}
              editable={(i === ex.sets.length - 1 && !set.done) || reopened.has(set.id)}
              isLast={i === ex.sets.length - 1}
              onEdit={() => setReopened((r) => new Set(r).add(set.id))}
              onDoneEditing={() =>
                setReopened((r) => {
                  const next = new Set(r);
                  next.delete(set.id);
                  return next;
                })
              }
            />
          ))}
        </ol>
      )}

      {shown?.lastLevel !== undefined && (
        <p class="hint past-weights">
          <span>Last level {shown.lastLevel}</span>
        </p>
      )}
      {shown && (shown.max || shown.last) && (
        <p class="hint past-weights">
          {shown.max && (
            <span>
              Max {shown.max.weight} {shown.max.unit}
            </span>
          )}
          {shown.last && (
            <span>
              Last {shown.last.startWeight} {shown.last.unit}
            </span>
          )}
        </p>
      )}

      <div class="card-actions">
        {/* The blue button is the next step: end the open set, or start the next one. */}
        {latestOpen ? (
          <button
            type="button"
            class="button start-set"
            onClick={() => {
              setReopened(new Set());
              editor.update((d) => endLatestSet(d, ex.id, Date.now()));
            }}
          >
            End {setWord(ex)} {ex.sets.length}
          </button>
        ) : (
          <button type="button" class="button start-set" onClick={() => void startNewSet()}>
            Start {setWord(ex)} {ex.sets.length + 1}
            {restSince !== undefined && <RestTimer since={restSince} />}
          </button>
        )}
        {/* Not while a set is being entered or corrected: finish that first (one Done at a time). */}
        {!latestOpen && reopened.size === 0 && (
          <button type="button" class="button card-done" onClick={done}>
            Done
          </button>
        )}
      </div>
    </section>
  );
}

interface SetRowProps {
  editor: Editor;
  exercise: SetExerciseDraft;
  set: SetDraft;
  index: number;
  previous: SetDraft | undefined;
  timing: SetTiming;
  /**
   * Whether the set shows its editing controls: the latest set always does; earlier sets
   * show a compact read-only line unless reopened with Edit set (long-press menu).
   */
  editable: boolean;
  isLast: boolean;
  onEdit: () => void;
  onDoneEditing: () => void;
}

function SetRow(props: SetRowProps) {
  const { editor, exercise: ex, set, index, previous, timing, editable, isLast } = props;
  const [showDetails, setShowDetails] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const numberButton = useRef<HTMLButtonElement>(null);
  const longPress = useLongPress(() => setMenuOpen(true));
  /** Closes the menu; after keyboard use, focus goes back to the set number. */
  function closeMenu(returnFocus: boolean) {
    setMenuOpen(false);
    if (returnFocus) numberButton.current?.focus();
  }
  const complete = set.endedAt !== undefined && set.segments.every((g) => segmentComplete(ex, g));

  function removeThisSet() {
    const { draft, restore } = removeSet(editor.draft.value, ex.id, set.id);
    editor.update(() => draft);
    showToast(`Removed ${setWord(ex)} ${index + 1}`, {
      label: 'Undo',
      run: () => editor.update(restore),
    });
  }

  function removeDrop(segmentId: string) {
    const { draft, restore } = removeSegment(editor.draft.value, ex.id, set.id, segmentId);
    editor.update(() => draft);
    showToast('Removed drop', { label: 'Undo', run: () => editor.update(restore) });
  }

  function stepWeightBy(segmentId: string, fallback: string, delta: number) {
    editor.update((d) =>
      mapSet(d, ex.id, set.id, (s) => ({
        ...s,
        segments: s.segments.map((g) =>
          g.id === segmentId ? { ...g, weight: stepWeight(g.weight, fallback, delta) } : g,
        ),
      })),
    );
  }

  /** Stepping reps is a reps entry, so it records the set's end like typing does. */
  function stepRepsBy(segmentId: string, fallback: string, delta: number) {
    editor.update((d) => {
      const e = d.exercises.find((x) => x.id === ex.id);
      const current =
        e?.type === 'weights'
          ? (e.sets.find((x) => x.id === set.id)?.segments.find((g) => g.id === segmentId)?.reps ??
            '')
          : '';
      return editSegment(
        d,
        ex.id,
        set.id,
        segmentId,
        'reps',
        stepReps(current, fallback, delta),
        Date.now(),
      );
    });
  }

  const stepSize = ex.type === 'weights' ? settings.value.weightStep[ex.unit] : 1;

  const label = setLabel(ex, index);

  return (
    <li
      class={`set ${editable ? '' : 'compact'} ${complete ? '' : 'incomplete'} ${menuOpen ? 'pressed' : ''}`}
      {...longPress}
    >
      <button
        ref={numberButton}
        type="button"
        class="set-number"
        data-long-press
        aria-label={`${label} options`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={(e) => {
          // Keyboard (Enter/Space) opens the menu; a tap only explains how.
          if (e.detail === 0) setMenuOpen(true);
          else
            showToast(
              `Press and hold ${ex.type === 'hiit' ? 'an interval' : 'a set'} for more options`,
            );
        }}
      >
        {index + 1}
      </button>
      <div class="set-body">
        {editable ? (
          <>
            {ex.type === 'hiit' &&
              set.segments.map((g) => (
                <HiitSegment
                  key={g.id}
                  editor={editor}
                  exerciseId={ex.id}
                  measure={ex.measure}
                  setId={set.id}
                  segment={g}
                  index={index}
                  previous={previous?.segments[0]}
                  onStepLevel={(fallback, dir) => stepWeightBy(g.id, fallback, dir)}
                />
              ))}
            {ex.type === 'weights' &&
              set.segments.map((g, gi) => {
                const what = `Set ${index + 1}${gi > 0 ? ` drop ${gi}` : ''}`;
                const weightFallback = set.segments[gi - 1]?.weight ?? '';
                const repsFallback = previous?.segments[gi]?.reps ?? '';
                return (
                  <div class="segment" key={g.id}>
                    <Stepper
                      class="reps"
                      inputMode="numeric"
                      value={g.reps}
                      placeholder={repsFallback || 'reps'}
                      label={`${what} reps`}
                      lessLabel={`${what}: 1 rep less`}
                      moreLabel={`${what}: 1 rep more`}
                      onInput={(value) =>
                        editor.update((d) =>
                          editSegment(d, ex.id, set.id, g.id, 'reps', value, Date.now()),
                        )
                      }
                      onStep={(dir) => stepRepsBy(g.id, repsFallback, dir)}
                    />
                    <span class="at">at</span>
                    <Stepper
                      class="weight"
                      inputMode="decimal"
                      value={g.weight}
                      placeholder={weightFallback || ex.unit}
                      label={`${what} weight in ${ex.unit}`}
                      lessLabel={`${what}: ${stepSize} ${ex.unit} less`}
                      moreLabel={`${what}: ${stepSize} ${ex.unit} more`}
                      onInput={(value) =>
                        editor.update((d) =>
                          editSegment(d, ex.id, set.id, g.id, 'weight', value, Date.now()),
                        )
                      }
                      onStep={(dir) => stepWeightBy(g.id, weightFallback, dir * stepSize)}
                    />
                    {gi > 0 && gi === set.segments.length - 1 && (
                      // Only the latest drop, so drops come off in order; a set itself is
                      // deleted from its long-press menu.
                      <button
                        type="button"
                        class="icon-button tiny remove-drop"
                        aria-label={`Remove drop ${gi} of set ${index + 1}`}
                        onClick={() => removeDrop(g.id)}
                      >
                        <Icon name="close" size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            <div class="set-footer">
              {ex.type === 'weights' && (
                <button
                  type="button"
                  class="link small"
                  onClick={() =>
                    editor.update((d) => addSegment(d, ex.id, set.id, settings.value.dropReps))
                  }
                >
                  + drop
                </button>
              )}
              <span class="spacer" />
              {(!isLast || set.done) && (
                <button type="button" class="link small" onClick={props.onDoneEditing}>
                  Done
                </button>
              )}
              <button
                type="button"
                class={`icon-button tiny ${showDetails ? 'active' : ''}`}
                aria-label={`${label} details`}
                aria-expanded={showDetails}
                onClick={() => setShowDetails((s) => !s)}
              >
                <Icon name="info" size={18} />
              </button>
              {isLast && set.segments.length === 1 && (
                // Only the latest set, once it has no drops left (the latest drop has its
                // own ✕); earlier sets are deleted from the long-press menu.
                <button
                  type="button"
                  class="icon-button tiny"
                  aria-label={`Delete ${label.toLowerCase()}`}
                  onClick={removeThisSet}
                >
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          </>
        ) : (
          <div class="set-summary">
            <EditSetButton
              set={set}
              exercise={ex}
              index={index}
              onEdit={(keyboard) => {
                props.onEdit();
                if (keyboard) focusSetReps(ex, index);
              }}
            />
            <Rest ms={timing.restMs} />
            <button
              type="button"
              class={`icon-button tiny ${showDetails ? 'active' : ''}`}
              aria-label={`${label} details`}
              aria-expanded={showDetails}
              onClick={() => setShowDetails((s) => !s)}
            >
              <Icon name="info" size={18} />
            </button>
          </div>
        )}
        {showDetails && (
          <p class="set-details">
            Started {clockTime(set.startedAt)}
            {set.endedAt !== undefined && <> · Entered {clockTime(set.endedAt)}</>}
            {timing.durationMs !== undefined && (
              <>
                {' '}
                · {ex.type === 'hiit' ? 'Interval' : 'Set'} {formatMs(timing.durationMs)}
              </>
            )}
            {timing.restMs !== undefined && <> · Rest {formatMs(timing.restMs)}</>}
          </p>
        )}
      </div>
      {menuOpen && (
        <Menu label={`${label} options`} class="set-menu" onClose={closeMenu}>
          {!editable && (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => {
                closeMenu(e.detail === 0);
                props.onEdit();
              }}
            >
              Edit {label.toLowerCase()}
            </button>
          )}
          {set.segments.slice(1).map((g, i) => (
            <button
              key={g.id}
              type="button"
              role="menuitem"
              onClick={(e) => {
                closeMenu(e.detail === 0);
                removeDrop(g.id);
              }}
            >
              Remove drop {i + 1}
              {g.reps || g.weight ? ` (${g.reps || '?'} at ${g.weight || '?'})` : ''}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            class="danger-text"
            onClick={() => {
              closeMenu(false);
              removeThisSet();
            }}
          >
            Delete {label.toLowerCase()}
          </button>
          <button type="button" role="menuitem" onClick={(e) => closeMenu(e.detail === 0)}>
            Cancel
          </button>
        </Menu>
      )}
    </li>
  );
}

/**
 * A set's read-only lines, one per drop: "8 at 110 kg", then "4 at 97.5 kg". A HIIT set
 * has one: "0:30 at level 8" or "500 at level 8".
 */
function SetLines({ set, exercise: ex }: { set: SetDraft; exercise: SetExerciseDraft }) {
  return (
    <span class="summary-text">
      {set.segments.map((g) =>
        ex.type === 'hiit' ? (
          <span key={g.id} class="summary-part">
            {hiitEffortText(g)} <span class="at">at</span> <span class="unit">level</span>{' '}
            {g.weight || '–'}
          </span>
        ) : (
          <span key={g.id} class="summary-part">
            {g.reps || '–'} <span class="at">at</span> {g.weight || '–'}{' '}
            <span class="unit">{ex.unit}</span>
          </span>
        ),
      )}
    </span>
  );
}

/** "0:30" or "120" for a HIIT set (both, if it was saved with both); "–" if not valid. */
function hiitEffortText(g: SegmentDraft): string {
  const seconds = parseHiitTime(g.reps);
  const distance = parseHiitDistance(g.distance ?? '');
  const parts = [
    ...(seconds === null ? [] : [formatDuration(seconds)]),
    ...(distance === null ? [] : [String(distance)]),
  ];
  return parts.length > 0 ? parts.join(' · ') : '–';
}

/** A set's lines as text, for screen readers. */
function setText(set: SetDraft, ex: SetExerciseDraft): string {
  if (ex.type === 'hiit') {
    const g = set.segments[0];
    return `${g ? hiitEffortText(g) : '–'} at level ${g?.weight || '–'}`;
  }
  const parts = set.segments.map((g) => `${g.reps || '–'} at ${g.weight || '–'}`).join(', ');
  return `${parts} ${ex.unit}`;
}

/** What a set is called on screen: HIIT's are intervals. */
const setWord = (ex: SetExerciseDraft) => (ex.type === 'hiit' ? 'interval' : 'set');
const setLabel = (ex: SetExerciseDraft, index: number) =>
  `${ex.type === 'hiit' ? 'Interval' : 'Set'} ${index + 1}`;

/** The accessible name of a set's first field: reps, or a HIIT set's time or distance. */
const firstFieldName = (ex: SetExerciseDraft) => (ex.type === 'hiit' ? ex.measure : 'reps');

/**
 * A HIIT set's fields: the time or the distance, then the level (with − / +). Entering the
 * time or distance records the set's end, as reps do for weights (see editSegment). A set
 * saved with both shows both, so either can be corrected.
 */
function HiitSegment(props: {
  editor: Editor;
  exerciseId: string;
  measure: HiitMeasure;
  setId: string;
  segment: SegmentDraft;
  index: number;
  previous: SegmentDraft | undefined;
  onStepLevel: (fallback: string, direction: -1 | 1) => void;
}) {
  const { editor, exerciseId, measure, setId, segment: g, index, previous } = props;
  const what = `Interval ${index + 1}`;
  const levelFallback = previous?.weight ?? '';
  const set = (field: 'reps' | 'distance', value: string) =>
    editor.update((d) => editSegment(d, exerciseId, setId, g.id, field, value, Date.now()));
  return (
    <div class="segment">
      {(measure === 'time' || g.reps) && (
        <input
          class="amount"
          type="text"
          inputMode="decimal"
          value={g.reps}
          placeholder={previous?.reps || 'sec'}
          aria-label={`${what} time`}
          onInput={(e) => set('reps', e.currentTarget.value)}
          onBlur={(e) => {
            // Show what was understood: "130" (seconds) becomes "2:10".
            const seconds = parseHiitTime(e.currentTarget.value);
            if (seconds !== null) set('reps', formatDuration(seconds));
          }}
        />
      )}
      {(measure === 'distance' || g.distance) && (
        <input
          class="amount"
          type="text"
          inputMode="decimal"
          value={g.distance ?? ''}
          placeholder={previous?.distance || 'distance'}
          aria-label={`${what} distance`}
          onInput={(e) => set('distance', e.currentTarget.value)}
        />
      )}
      <span class="at">at</span>
      <Stepper
        class="weight"
        inputMode="decimal"
        value={g.weight}
        placeholder={levelFallback || 'level'}
        label={`${what} level`}
        lessLabel={`${what}: 1 level less`}
        moreLabel={`${what}: 1 level more`}
        onInput={(value) =>
          editor.update((d) => editSegment(d, exerciseId, setId, g.id, 'weight', value, Date.now()))
        }
        onStep={(dir) => props.onStepLevel(levelFallback, dir)}
      />
    </div>
  );
}

/** Focuses an element once the next render is on screen (the card is replaced). */
export function focusLater(selector: string) {
  requestAnimationFrame(() => document.querySelector<HTMLElement>(selector)?.focus());
}

/** The rest before a finished set (previous set's end → its start), e.g. "1:45 rest". */
function Rest({ ms }: { ms: number | undefined }) {
  return ms === undefined ? null : <span class="set-rest">{formatMs(ms)} rest</span>;
}

/**
 * A finished set's lines (one per drop), as a button that opens the set for editing.
 * Holding it still opens the set menu (data-long-press lets useLongPress see it).
 */
function EditSetButton({
  set,
  exercise,
  index,
  onEdit,
}: {
  set: SetDraft;
  exercise: SetExerciseDraft;
  index: number;
  /** `keyboard`: activated with Enter or Space, so focus should follow into the set. */
  onEdit: (keyboard: boolean) => void;
}) {
  return (
    <button
      type="button"
      class="set-edit"
      data-long-press
      aria-label={`Edit ${setWord(exercise)} ${index + 1}: ${setText(set, exercise)}`}
      onClick={(e) => onEdit(e.detail === 0)}
    >
      <SetLines set={set} exercise={exercise} />
    </button>
  );
}

/** After opening a set from the keyboard, put the cursor in its first field (reps). */
function focusSetReps(ex: SetExerciseDraft, index: number) {
  focusLater(
    `[data-exercise-id="${ex.id}"] input[aria-label="${setLabel(ex, index)} ${firstFieldName(ex)}"]`,
  );
}

/**
 * Time since the last set ended, ticking each second, on the Start set button. Hidden
 * from screen readers so the button's name doesn't change every second; gone after
 * REST_TIMER_MAX_MS.
 */
function RestTimer({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  const elapsed = now - since;
  if (elapsed < 0 || elapsed > REST_TIMER_MAX_MS) return null;
  return (
    <span class="rest-timer" aria-hidden="true">
      {formatMs(elapsed)}
    </span>
  );
}
