import { useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { findLastUse, findMaxWeight, type MaxWeight } from '../db/workouts';
import {
  applyLastUse,
  chooseUnit,
  defaultSetReps,
  defaultSetWeight,
  stepReps,
  stepWeight,
  type LastUse,
} from '../model/defaults';
import type { SetDraft, WeightExerciseDraft } from '../model/draft';
import { startSet } from '../model/draft';
import {
  addSegment,
  closeExercise,
  editSegment,
  endLatestSet,
  mapSet,
  mapWeightExercise,
  openExercise,
  removeExercise,
  removeSegment,
  removeSet,
} from '../model/edit';
import { parseAmount, parseReps } from '../model/parse';
import {
  formatMs,
  lastEndBefore,
  REST_TIMER_MAX_MS,
  restTimerSince,
  setTimings,
  type SetTiming,
} from '../model/setTiming';
import { clockTime } from '../model/time';
import type { ExerciseName, Unit } from '../model/types';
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
  exercise: WeightExerciseDraft;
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
  const { id: workoutId, date, startTime } = editor.draft.value;
  /**
   * The last-use lookup for the current name and workout position, keyed so a stale
   * result (from before the name, date or start time changed) is never used.
   */
  const lookup = useRef<{ key: string; result: Promise<LastUse | undefined> } | null>(null);
  /** Earlier sets reopened for a correction (see SetRow's editable). */
  const [reopened, setReopened] = useState<ReadonlySet<string>>(new Set());
  const key = nameKey(ex.name);
  const unstarted = ex.sets.length === 0;
  const lookupKey = `${key}|${date}|${startTime}|${workoutId}`;

  /**
   * How this exercise was done last time, cached per name and workout position. Reads the
   * live draft rather than this render's props, so a Start set tapped right after a name
   * is picked (before a re-render) still looks up the new name.
   */
  function lastUse(): Promise<LastUse | undefined> {
    const d = editor.draft.value;
    const current = d.exercises.find((x) => x.id === ex.id);
    const name = current ? nameKey(current.name) : '';
    if (!name) return Promise.resolve(undefined);
    const cacheKey = `${name}|${d.date}|${d.startTime}|${d.id}`;
    if (lookup.current?.key !== cacheKey) {
      const result = getDb()
        .then((db) => findLastUse(db, name, [d.date, d.startTime, d.id]))
        .catch((e: unknown) => {
          console.error('Last-use lookup failed', e);
          return undefined;
        });
      lookup.current = { key: cacheKey, result };
    }
    return lookup.current.result;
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
  const [history, setHistory] = useState<{ key: string; max?: MaxWeight; last?: LastUse } | null>(
    null,
  );
  useEffect(() => {
    if (!key || !unstarted) return;
    let live = true;
    const timer = setTimeout(() => {
      // Together, so the line appears once, complete.
      Promise.all([getDb().then((db) => findMaxWeight(db, key)), lastUse()])
        .then(([max, last]) => {
          if (live) setHistory({ key: lookupKey, max, last });
        })
        .catch((e: unknown) => console.error('Max weight lookup failed', e));
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [lookupKey, unstarted]);
  const shown = unstarted && history?.key === lookupKey ? history : undefined;

  /**
   * Start set: records the start time at the tap, then (after the last-use lookup, which is
   * usually already done) applies the unit default and adds the set with its weight default.
   */
  async function startNewSet() {
    const now = Date.now();
    // Starting a set closes any earlier set reopened for a correction.
    setReopened(new Set());
    const found = await lastUse();
    editor.update((d) =>
      mapWeightExercise(d, ex.id, (e) => {
        const withUnit = applyLastUse(e, found, settings.value.defaultUnit);
        return {
          ...withUnit,
          // The set before is finished now, so it stays a compact line if it
          // becomes the latest again (e.g. the new one is removed).
          sets: [
            ...withUnit.sets.map((s) => (s.done ? s : { ...s, done: true })),
            startSet(
              now,
              defaultSetWeight(withUnit, found),
              defaultSetReps(withUnit, settings.value.firstSetReps),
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
        summary={unstarted ? undefined : `${ex.sets.length} set${ex.sets.length === 1 ? '' : 's'}`}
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
                  unit={ex.unit}
                  index={i}
                  onEdit={(keyboard) => {
                    // Open the exercise with this set ready to correct.
                    setReopened((r) => new Set(r).add(set.id));
                    editor.update((d) => openExercise(d, ex.id));
                    if (keyboard) focusSetReps(ex.id, i);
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
            editor.update((d) => mapWeightExercise(d, ex.id, (x) => ({ ...x, name })))
          }
          onPick={onPickName}
          onCommit={onCommitName}
        />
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
            End set {ex.sets.length}
          </button>
        ) : (
          <button type="button" class="button start-set" onClick={() => void startNewSet()}>
            Start set {ex.sets.length + 1}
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
  exercise: WeightExerciseDraft;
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
  const complete =
    set.endedAt !== undefined &&
    set.segments.every((g) => parseReps(g.reps) !== null && parseAmount(g.weight) !== null);

  function removeThisSet() {
    const { draft, restore } = removeSet(editor.draft.value, ex.id, set.id);
    editor.update(() => draft);
    showToast(`Removed set ${index + 1}`, { label: 'Undo', run: () => editor.update(restore) });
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

  const stepSize = settings.value.weightStep[ex.unit];

  const label = `Set ${index + 1}`;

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
          else showToast('Press and hold a set for more options');
        }}
      >
        {index + 1}
      </button>
      <div class="set-body">
        {editable ? (
          <>
            {set.segments.map((g, gi) => {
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
              <button
                type="button"
                class="link small"
                onClick={() =>
                  editor.update((d) => addSegment(d, ex.id, set.id, settings.value.dropReps))
                }
              >
                + drop
              </button>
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
              unit={ex.unit}
              index={index}
              onEdit={(keyboard) => {
                props.onEdit();
                if (keyboard) focusSetReps(ex.id, index);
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
            {timing.durationMs !== undefined && <> · Set {formatMs(timing.durationMs)}</>}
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

/** A set's read-only lines, one per drop: "8 at 110 kg", then "4 at 97.5 kg". */
function SetLines({ set, unit }: { set: SetDraft; unit: Unit }) {
  return (
    <span class="summary-text">
      {set.segments.map((g) => (
        <span key={g.id} class="summary-part">
          {g.reps || '–'} <span class="at">at</span> {g.weight || '–'}{' '}
          <span class="unit">{unit}</span>
        </span>
      ))}
    </span>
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
  unit,
  index,
  onEdit,
}: {
  set: SetDraft;
  unit: Unit;
  index: number;
  /** `keyboard`: activated with Enter or Space, so focus should follow into the set. */
  onEdit: (keyboard: boolean) => void;
}) {
  const text = set.segments.map((g) => `${g.reps || '–'} at ${g.weight || '–'}`).join(', ');
  return (
    <button
      type="button"
      class="set-edit"
      data-long-press
      aria-label={`Edit set ${index + 1}: ${text} ${unit}`}
      onClick={(e) => onEdit(e.detail === 0)}
    >
      <SetLines set={set} unit={unit} />
    </button>
  );
}

/** After opening a set from the keyboard, put the cursor in its reps. */
function focusSetReps(exerciseId: string, index: number) {
  focusLater(`[data-exercise-id="${exerciseId}"] input[aria-label="Set ${index + 1} reps"]`);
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
