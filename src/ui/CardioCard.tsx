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

  /** Removes a drop (any row but the first), with Undo. */
  function removeDrop(intervalId: string) {
    const { draft, restore } = removeInterval(editor.draft.value, ex.id, intervalId);
    editor.update(() => draft);
    showToast('Removed drop', { label: 'Undo', run: () => editor.update(restore) });
  }

  if (ex.closed) {
    const unstarted = isFresh(ex); // e.g. a copy, with one blank row
    return (
      <ClosedExercise
        name={ex.name}
        summary={unstarted ? undefined : total > 0 ? formatDuration(total) : '–'}
        onRemove={unstarted ? remove : undefined}
        onOpen={() => {
          editor.update((d) => openExercise(d, ex.id));
          focusLater(`[data-exercise-id="${ex.id}"] .start-set`);
        }}
      >
        {!unstarted && (
          <ol class="sets">
            <li class="set compact cardio">
              <span class="summary-text">
                {ex.intervals.map((iv) => (
                  <span key={iv.id} class="summary-part">
                    {iv.duration || '–'} <span class="at">at</span> <span class="unit">level</span>{' '}
                    {iv.value || '–'}
                  </span>
                ))}
              </span>
            </li>
          </ol>
        )}
      </ClosedExercise>
    );
  }

  const complete = ex.intervals.every(
    (iv) => parseDuration(iv.duration) !== null && parseAmount(iv.value) !== null,
  );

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

      {/* Cardio is a single set: a time at a level, then any drops, one per line. */}
      <ol class="sets">
        <li class={`set cardio ${complete ? '' : 'incomplete'}`}>
          <div class="set-body">
            {ex.intervals.map((iv, i) => {
              const prev = ex.intervals[i - 1];
              return (
                <div class="segment" key={iv.id}>
                  <input
                    class="duration"
                    type="text"
                    inputMode="decimal"
                    value={iv.duration}
                    placeholder={prev?.duration || 'm:ss'}
                    aria-label={i === 0 ? 'Duration' : `Drop ${i} duration`}
                    onInput={(e) => {
                      const value = e.currentTarget.value;
                      editor.update((d) => editInterval(d, ex.id, iv.id, 'duration', value));
                    }}
                    onBlur={(e) => {
                      // Show what was understood: "90" or "1.30" becomes "1:30".
                      const seconds = parseDuration(e.currentTarget.value);
                      if (seconds !== null) {
                        const formatted = formatDuration(seconds);
                        editor.update((d) => editInterval(d, ex.id, iv.id, 'duration', formatted));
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
                    aria-label={i === 0 ? 'Level' : `Drop ${i} level`}
                    onInput={(e) => {
                      const value = e.currentTarget.value;
                      editor.update((d) => editInterval(d, ex.id, iv.id, 'value', value));
                    }}
                  />
                  {i > 0 && i === ex.intervals.length - 1 && (
                    // Only the latest drop, so drops come off in order.
                    <button
                      type="button"
                      class="icon-button tiny remove-drop"
                      aria-label={`Remove drop ${i}`}
                      onClick={() => removeDrop(iv.id)}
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
                onClick={() => editor.update((d) => addInterval(d, ex.id))}
              >
                + drop
              </button>
            </div>
          </div>
        </li>
      </ol>
      {total > 0 && <p class="hint total">Total {formatDuration(total)}</p>}

      <div class="card-actions">
        {/* Entering the set is all there is, so Done is the next step. */}
        <button
          type="button"
          class="button start-set"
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
