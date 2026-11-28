import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { findLastUse } from '../db/workouts';
import {
  applyLastUse,
  chooseUnit,
  defaultSetWeight,
  stepWeight,
  type LastUse,
} from '../model/defaults';
import type { SetDraft, WeightExerciseDraft } from '../model/draft';
import { startSet } from '../model/draft';
import {
  addSegment,
  addSet,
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
import { showToast } from './toastStore';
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
  const [last, setLast] = useState<LastUse | undefined>(undefined);
  const key = nameKey(ex.name);

  // Look up how this exercise was done last time: sets the unit default and the
  // first set's weight default.
  useEffect(() => {
    if (!key) {
      setLast(undefined);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        const found = await findLastUse(await getDb(), key, [date, startTime, workoutId]);
        if (!live) return;
        setLast(found);
        editor.update((d) =>
          mapWeightExercise(d, ex.id, (e) => applyLastUse(e, found, DEFAULT_UNIT)),
        );
      })();
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, date, startTime, workoutId, editor, ex.id]);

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
            />
          ))}
        </ol>
      )}

      <button
        type="button"
        class="button start-set"
        onClick={() =>
          editor.update((d) => addSet(d, ex.id, startSet(Date.now(), defaultSetWeight(ex, last))))
        }
      >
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
}

function SetRow({ editor, exercise: ex, set, index, previous, timing }: SetRowProps) {
  const [showDetails, setShowDetails] = useState(false);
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

  function step(segmentId: string, fallback: string, delta: number) {
    editor.update((d) =>
      mapSet(d, ex.id, set.id, (s) => ({
        ...s,
        segments: s.segments.map((g) =>
          g.id === segmentId ? { ...g, weight: stepWeight(g.weight, fallback, delta) } : g,
        ),
      })),
    );
  }

  const stepSize = WEIGHT_STEP[ex.unit];

  return (
    <li class={`set ${complete ? '' : 'incomplete'}`}>
      <span class="set-number" aria-hidden="true">
        {index + 1}
      </span>
      <div class="set-body">
        {set.segments.map((g, gi) => {
          const what = `Set ${index + 1}${gi > 0 ? ` drop ${gi}` : ''}`;
          const weightFallback = set.segments[gi - 1]?.weight ?? '';
          return (
            <div class="segment" key={g.id}>
              <input
                class="reps"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                value={g.reps}
                placeholder={previous?.segments[gi]?.reps || 'reps'}
                aria-label={`${what} reps`}
                onInput={(e) => {
                  const value = e.currentTarget.value;
                  editor.update((d) =>
                    editSegment(d, ex.id, set.id, g.id, 'reps', value, Date.now()),
                  );
                }}
              />
              <span class="at">at</span>
              <div class="stepper">
                <StepButton
                  label={`${what}: ${stepSize} ${ex.unit} less`}
                  onStep={() => step(g.id, weightFallback, -stepSize)}
                >
                  −
                </StepButton>
                <input
                  class="weight"
                  type="text"
                  inputMode="decimal"
                  value={g.weight}
                  placeholder={weightFallback || 'weight'}
                  aria-label={`${what} weight`}
                  onInput={(e) => {
                    const value = e.currentTarget.value;
                    editor.update((d) =>
                      editSegment(d, ex.id, set.id, g.id, 'weight', value, Date.now()),
                    );
                  }}
                />
                <StepButton
                  label={`${what}: ${stepSize} ${ex.unit} more`}
                  onStep={() => step(g.id, weightFallback, stepSize)}
                >
                  +
                </StepButton>
              </div>
              <span class="unit">{ex.unit}</span>
              {gi > 0 && (
                <button
                  type="button"
                  class="icon-button tiny"
                  aria-label={`Remove drop ${gi}`}
                  onClick={() => removeDrop(g.id)}
                >
                  ✕
                </button>
              )}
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
          <button
            type="button"
            class={`icon-button tiny ${showDetails ? 'active' : ''}`}
            aria-label={`Set ${index + 1} details`}
            aria-expanded={showDetails}
            onClick={() => setShowDetails((s) => !s)}
          >
            ⓘ
          </button>
          <button
            type="button"
            class="icon-button tiny"
            aria-label={`Remove set ${index + 1}`}
            onClick={removeThisSet}
          >
            🗑
          </button>
        </div>
        {showDetails && (
          <p class="set-details">
            Started {clockTime(set.startedAt)}
            {set.endedAt !== undefined && <> · Entered {clockTime(set.endedAt)}</>}
            {timing.durationMs !== undefined && <> · Set {formatMs(timing.durationMs)}</>}
            {timing.restMs !== undefined && <> · Rest {formatMs(timing.restMs)}</>}
          </p>
        )}
      </div>
    </li>
  );
}

/** Wait this long before a held − / + starts repeating, then repeat at this interval. */
const HOLD_DELAY_MS = 450;
const HOLD_REPEAT_MS = 110;

/**
 * A − / + button that steps once per tap and keeps stepping while held. Pointer presses
 * don't take focus, so the on-screen keyboard stays as it was.
 */
function StepButton({
  label,
  onStep,
  children,
}: {
  label: string;
  onStep: () => void;
  children: ComponentChildren;
}) {
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const stop = () => {
    clearTimeout(delay.current);
    clearInterval(repeat.current);
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      class="step"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        onStep();
        stop();
        delay.current = setTimeout(() => {
          repeat.current = setInterval(onStep, HOLD_REPEAT_MS);
        }, HOLD_DELAY_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // Keyboard activation (Enter/Space) arrives as a click with detail 0.
      onClick={(e) => {
        if (e.detail === 0) onStep();
      }}
    >
      {children}
    </button>
  );
}
