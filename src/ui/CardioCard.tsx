import type { CardioExerciseDraft } from '../model/draft';
import {
  addInterval,
  closeExercise,
  editInterval,
  isFresh,
  mapCardioExercise,
  openExercise,
  removeExercise,
  removeInterval,
} from '../model/edit';
import { formatDuration, parseAmount, parseDuration } from '../model/parse';
import type { ExerciseName } from '../model/types';
import type { Editor } from '../state/editor';
import { ClosedExercise } from './ClosedExercise';
import { Combobox } from './Combobox';
import { focusLater } from './ExerciseCard';
import { Icon } from './Icon';
import { showToast } from './toastStore';
import { TypeToggle } from './TypeToggle';

interface Props {
  editor: Editor;
  exercise: CardioExerciseDraft;
  /** Known exercise names for the name combo box, most recent first. */
  names: readonly ExerciseName[];
  /** Refreshes `names` when the suggestions open. */
  onNamesOpen: () => void;
  /** A known name was picked from the suggestions. */
  onPickName: (name: ExerciseName) => void;
  /** The user finished editing the name, which was `previous` before. */
  onCommitName: (previous: string) => void;
}

export function CardioCard({
  editor,
  exercise: ex,
  names,
  onNamesOpen,
  onPickName,
  onCommitName,
}: Props) {
  const total = ex.intervals.reduce((sum, i) => sum + (parseDuration(i.duration) ?? 0), 0);

  function remove() {
    const { draft, restore } = removeExercise(editor.draft.value, ex.id);
    editor.update(() => draft);
    showToast(`Removed ${ex.name.trim() || 'exercise'}`, {
      label: 'Undo',
      run: () => editor.update(restore),
    });
  }

  function removeRow(intervalId: string, index: number) {
    const { draft, restore } = removeInterval(editor.draft.value, ex.id, intervalId);
    editor.update(() => draft);
    showToast(`Removed interval ${index + 1}`, {
      label: 'Undo',
      run: () => editor.update(restore),
    });
  }

  if (ex.closed) {
    const n = ex.intervals.length;
    const unstarted = isFresh(ex); // e.g. a copy, with one blank interval

    return (
      <ClosedExercise
        name={ex.name}
        summary={
          unstarted
            ? undefined
            : total > 0
              ? formatDuration(total)
              : `${n} interval${n === 1 ? '' : 's'}`
        }
        onOpen={() => {
          editor.update((d) => openExercise(d, ex.id));
          focusLater(`[data-exercise-id="${ex.id}"] .start-set`);
        }}
      >
        {!unstarted && (
          <ol class="sets">
            {ex.intervals.map((iv, i) => (
              <li key={iv.id} class="set compact">
                <span class="set-number">{i + 1}</span>
                <span class="summary-text">
                  <span class="summary-part">
                    {iv.duration || '–'} <span class="at">at</span> {iv.value || '–'}{' '}
                    <span class="unit">level</span>
                  </span>
                </span>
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
            editor.update((d) => mapCardioExercise(d, ex.id, (x) => ({ ...x, name })))
          }
          onPick={onPickName}
          onCommit={onCommitName}
        />
        <span class="metric-label">level</span>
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

      {ex.intervals.length > 0 && (
        <ol class="sets">
          {ex.intervals.map((iv, i) => {
            const prev = ex.intervals[i - 1];
            const complete = parseDuration(iv.duration) !== null && parseAmount(iv.value) !== null;
            return (
              <li key={iv.id} class={`set interval ${complete ? '' : 'incomplete'}`}>
                <span class="set-number" aria-hidden="true">
                  {i + 1}
                </span>
                <div class="set-body">
                  <div class="segment">
                    <input
                      class="duration"
                      type="text"
                      inputMode="decimal"
                      value={iv.duration}
                      placeholder={prev?.duration || 'm:ss'}
                      aria-label={`Interval ${i + 1} duration`}
                      onInput={(e) => {
                        const value = e.currentTarget.value;
                        editor.update((d) => editInterval(d, ex.id, iv.id, 'duration', value));
                      }}
                      onBlur={(e) => {
                        // Show what was understood: "90" or "1.30" becomes "1:30".
                        const seconds = parseDuration(e.currentTarget.value);
                        if (seconds !== null) {
                          const formatted = formatDuration(seconds);
                          editor.update((d) =>
                            editInterval(d, ex.id, iv.id, 'duration', formatted),
                          );
                        }
                      }}
                    />
                    <span class="at">at</span>
                    <input
                      class="weight"
                      type="text"
                      inputMode="decimal"
                      value={iv.value}
                      placeholder={prev?.value || 'level'}
                      aria-label={`Interval ${i + 1} level`}
                      onInput={(e) => {
                        const value = e.currentTarget.value;
                        editor.update((d) => editInterval(d, ex.id, iv.id, 'value', value));
                      }}
                    />
                  </div>
                </div>
                <div class="set-actions">
                  <button
                    type="button"
                    class="icon-button tiny"
                    aria-label={`Remove interval ${i + 1}`}
                    onClick={() => removeRow(iv.id, i)}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {total > 0 && <p class="hint total">Total {formatDuration(total)}</p>}

      <div class="card-actions">
        <button
          type="button"
          class="button start-set"
          onClick={() => editor.update((d) => addInterval(d, ex.id))}
        >
          + Interval
        </button>
        <button
          type="button"
          class="button card-done"
          onClick={() => {
            editor.update((d) => closeExercise(d, ex.id, Date.now()));
            focusLater(`[data-exercise-id="${ex.id}"] .closed-head`);
          }}
        >
          Done
        </button>
      </div>
    </section>
  );
}
