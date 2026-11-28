import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { findLastUse } from '../db/workouts';
import {
  applyLastUse,
  chooseUnit,
  defaultSetWeight,
  stepReps,
  stepWeight,
  type LastUse,
} from '../model/defaults';
import type { SetDraft, WeightExerciseDraft } from '../model/draft';
import { startSet } from '../model/draft';
import {
  addSegment,
  editSegment,
  mapSet,
  mapWeightExercise,
  removeExercise,
  removeSegment,
  removeSet,
} from '../model/edit';
import { parseAmount, parseReps } from '../model/parse';
import { formatMs, setTimings, type SetTiming } from '../model/setTiming';
import { clockTime } from '../model/time';
import type { ExerciseName, Unit } from '../model/types';
import { nameKey } from '../model/validate';
import type { Editor } from '../state/editor';
import { DEFAULT_UNIT, WEIGHT_STEP } from '../state/settings';
import { Combobox } from './Combobox';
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
}

export function ExerciseCard({ editor, exercise: ex, names, onNamesOpen, onPickName }: Props) {
  const { id: workoutId, date, startTime } = editor.draft.value;
  /**
   * The last-use lookup for the current name and workout position, keyed so a stale
   * result (from before the name, date or start time changed) is never used.
   */
  const lookup = useRef<{ key: string; result: Promise<LastUse | undefined> } | null>(null);
  /** Earlier sets reopened for a correction (see SetRow's editable). */
  const [reopened, setReopened] = useState<ReadonlySet<string>>(new Set());
  const key = nameKey(ex.name);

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
          mapWeightExercise(d, ex.id, (e) => applyLastUse(e, found, DEFAULT_UNIT)),
        );
      });
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // lastUse is keyed by lookupKey, which covers everything it reads.
  }, [lookupKey, editor, ex.id]);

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
        const withUnit = applyLastUse(e, found, DEFAULT_UNIT);
        return {
          ...withUnit,
          sets: [...withUnit.sets, startSet(now, defaultSetWeight(withUnit, found))],
        };
      }),
    );
  }

  const timings = setTimings(ex.sets);

  function remove() {
    const { draft, restore } = removeExercise(editor.draft.value, ex.id);
    editor.update(() => draft);
    showToast(`Removed ${ex.name.trim() || 'exercise'}`, {
      label: 'Undo',
      run: () => editor.update(restore),
    });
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
          ✕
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
              editable={i === ex.sets.length - 1 || reopened.has(set.id)}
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

      <button type="button" class="button start-set" onClick={() => void startNewSet()}>
        Start set {ex.sets.length + 1}
      </button>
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
  const longPress = useLongPress(() => setMenuOpen(true));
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

  const stepSize = WEIGHT_STEP[ex.unit];

  const label = `Set ${index + 1}`;

  return (
    <li class={`set ${complete ? '' : 'incomplete'} ${menuOpen ? 'pressed' : ''}`} {...longPress}>
      <button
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
                </div>
              );
            })}
            <div class="set-footer">
              <button
                type="button"
                class="link small"
                onClick={() => editor.update((d) => addSegment(d, ex.id, set.id))}
              >
                + drop
              </button>
              <span class="spacer" />
              {!isLast && (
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
                ⓘ
              </button>
            </div>
          </>
        ) : (
          <div class="set-summary">
            <span class="summary-text">
              {set.segments.map((g, gi) => (
                <span key={g.id} class="summary-part">
                  {gi > 0 && <span class="drop-mark"> ↓ </span>}
                  {g.reps || '–'} <span class="at">at</span> {g.weight || '–'}
                </span>
              ))}{' '}
              <span class="unit">{ex.unit}</span>
            </span>
            <button
              type="button"
              class={`icon-button tiny ${showDetails ? 'active' : ''}`}
              aria-label={`${label} details`}
              aria-expanded={showDetails}
              onClick={() => setShowDetails((s) => !s)}
            >
              ⓘ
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
        <SetMenu label={label} onClose={() => setMenuOpen(false)}>
          {!editable && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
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
              onClick={() => {
                setMenuOpen(false);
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
              setMenuOpen(false);
              removeThisSet();
            }}
          >
            Delete {label.toLowerCase()}
          </button>
          <button type="button" role="menuitem" onClick={() => setMenuOpen(false)}>
            Cancel
          </button>
        </SetMenu>
      )}
    </li>
  );
}

/**
 * The options menu opened by long-pressing a set. Closes on Escape or a press outside it,
 * and moves focus into the menu so keyboard users can act on it.
 */
function SetMenu({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // The parent passes a new onClose on every render; read the latest through a ref so
  // the effect below runs once (re-running it would refocus the first item).
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    // Defer so the press that opened the menu doesn't immediately close it.
    const t = setTimeout(() => document.addEventListener('pointerdown', outside), 0);
    document.addEventListener('keydown', escape);
    return () => {
      clearTimeout(t);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  return (
    <div ref={ref} class="set-menu" role="menu" aria-label={`${label} options`}>
      {children}
    </div>
  );
}
