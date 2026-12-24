import { backUpSoon } from '../backup/backup';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { listNames } from '../db/names';
import { deleteWorkout, listLocations } from '../db/workouts';
import { newWeightExercise, type WorkoutDraft } from '../model/draft';
import { canResume, endWorkout, resumeRemainingMs, resumeWorkout } from '../model/endWindow';
import { addExercise, finishOpenSets, isUntouchedCopy, removeCopies } from '../model/edit';
import { formatDay, formatTimeRange } from '../model/format';
import { isValidDate, isValidTime } from '../model/time';
import { normalizeName } from '../model/validate';
import type { ExerciseName } from '../model/types';
import type { Editor as EditorStore, SaveStatus } from '../state/editor';
import { settings } from '../state/settings';
import { navigate } from '../router';
import { ConfirmDialog } from './ConfirmDialog';
import { ExerciseItem } from './ExerciseItem';
import { Icon } from './Icon';
import { Menu } from './Menu';
import { PageHeader } from './PageHeader';
import { showToast } from './toastStore';

const STATUS_TEXT: Record<SaveStatus, string> = {
  new: 'Not saved yet',
  incomplete: 'Not saved: needs a date and start time',
  saving: 'Saving…',
  saved: 'Saved ✓',
  error: "Couldn't save",
};

export function Editor({ editor }: { editor: EditorStore }) {
  const d = editor.draft.value;
  const [names, setNames] = useState<ExerciseName[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const reloadNames = useCallback(() => {
    void getDb().then(listNames).then(setNames);
  }, []);
  useEffect(reloadNames, [reloadNames]);
  const [locations, setLocations] = useState<string[]>([]);
  useEffect(() => {
    void getDb()
      .then((db) => listLocations(db))
      .then(setLocations)
      .catch((e: unknown) => console.error('Could not read locations', e));
  }, []);

  async function confirmDelete() {
    setConfirming(false);
    await editor.dispose({ save: false });
    await deleteWorkout(await getDb(), d.id);
    navigate('/', { replace: true });
  }

  const status = editor.status.value;
  const menuButton = useRef<HTMLButtonElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  function closeMenu(returnFocus: boolean) {
    setMenuOpen(false);
    if (returnFocus) menuButton.current?.focus();
  }

  /** Different workout today: drop the exercises copied from the last one. */
  function clearCopies() {
    const { draft, restore } = removeCopies(editor.draft.value);
    editor.update(() => draft);
    // The note goes away with them; adding an exercise is the likely next step.
    addButton.current?.focus();
    showToast('Removed the copied exercises', {
      label: 'Undo',
      run: () => editor.update(restore),
    });
  }

  return (
    <article class="workout">
      <PageHeader
        title={isValidDate(d.date) ? formatDay(d.date) : 'Workout'}
        back
        subtitle={<p class={`save-status ${status}`}>{STATUS_TEXT[status]}</p>}
      >
        {editor.persisted.value && (
          <div class="menu">
            <button
              ref={menuButton}
              type="button"
              class="icon-button"
              aria-label="Workout options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <Icon name="more" />
            </button>
            {menuOpen && (
              <Menu
                label="Workout options"
                class="menu-list"
                anchor={menuButton}
                onClose={closeMenu}
              >
                <button
                  type="button"
                  role="menuitem"
                  class="danger-text"
                  onClick={() => {
                    // Focus the menu button first: the dialog returns focus there on close.
                    closeMenu(true);
                    setConfirming(true);
                  }}
                >
                  Delete workout…
                </button>
              </Menu>
            )}
          </div>
        )}
      </PageHeader>
      {/* Autosave runs on every edit, so only failures are announced to screen readers. */}
      <p class="visually-hidden" role="status">
        {status === 'error' ? "Couldn't save the workout" : ''}
      </p>

      <div class="when">
        <label>
          <span>Date</span>
          <input
            type="date"
            value={d.date}
            required
            onChange={(e) => {
              const date = e.currentTarget.value;
              if (isValidDate(date)) editor.update((x) => ({ ...x, date }));
            }}
          />
        </label>
        <label>
          <span>Start</span>
          <input
            type="time"
            value={d.startTime}
            required
            onChange={(e) => {
              const startTime = e.currentTarget.value;
              if (isValidTime(startTime)) editor.update((x) => ({ ...x, startTime }));
            }}
          />
        </label>
      </div>

      <label class="location">
        <span>Location</span>
        <input
          type="text"
          value={d.location ?? ''}
          placeholder="e.g. Home or a gym"
          autocapitalize="words"
          autocomplete="off"
          enterKeyHint="done"
          list="workout-locations"
          onInput={(e) => {
            const location = e.currentTarget.value;
            editor.update((x) => ({ ...x, location }));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <datalist id="workout-locations">
          {locations.map((l) => (
            <option key={l} value={l} />
          ))}
        </datalist>
      </label>

      {!editor.persisted.value &&
        d.copiedFrom !== undefined &&
        d.exercises.some(isUntouchedCopy) && (
          <div class="copied-note">
            <p class="hint">Exercises from your last workout ({formatDay(d.copiedFrom)}).</p>
            <button
              type="button"
              class="link small"
              aria-label="Clear copied exercises"
              onClick={clearCopies}
            >
              Clear
            </button>
          </div>
        )}

      {d.exercises.map((e) => (
        <ExerciseItem
          key={e.id}
          editor={editor}
          exercise={e}
          names={names}
          reloadNames={reloadNames}
        />
      ))}

      {/* An ended workout takes no new exercises (Resume brings this back). */}
      {!d.endTime && (
        <button
          ref={addButton}
          type="button"
          class="button add-exercise"
          onClick={() =>
            editor.update((x) => addExercise(x, newWeightExercise(settings.value.defaultUnit)))
          }
        >
          + Add exercise
        </button>
      )}

      <WorkoutEnd editor={editor} />

      {confirming && (
        <ConfirmDialog
          title="Delete workout?"
          message={`Delete the workout from ${formatDay(d.date)}, ${d.startTime}? This can't be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </article>
  );
}

/** Why End workout is disabled before the first save: what it takes to start the workout. */
function startHint(d: WorkoutDraft): string {
  const copies = d.exercises.filter(isUntouchedCopy);
  if (copies.length === 0) return 'Add an exercise to start the workout.';
  return copies.some((e) => e.type !== 'cardio')
    ? 'Start a set to begin the workout.'
    : 'Fill in an interval to begin the workout.';
}

/** End workout / Resume (for 10 minutes) / editable end time afterwards. */
function WorkoutEnd({ editor }: { editor: EditorStore }) {
  const d = editor.draft.value;
  const [now, setNow] = useState(Date.now());
  const resumable = canResume(d, now);
  /** Where it was done, as it will be saved. */
  const place = normalizeName(d.location ?? '');

  // Re-render while Resume is available, so the countdown updates and it disappears on time.
  useEffect(() => {
    if (!resumable) return;
    const remaining = resumeRemainingMs(d, Date.now());
    const tick = setTimeout(() => setNow(Date.now()), Math.min(remaining, 15_000));
    return () => clearTimeout(tick);
  }, [resumable, now, d]);

  if (!d.endTime) {
    return (
      <div class="workout-end">
        <button
          type="button"
          class="button end"
          disabled={!editor.persisted.value}
          aria-describedby={editor.persisted.value ? undefined : 'end-hint'}
          onClick={() => {
            const now = new Date();
            // A set done as it was filled in counts as done (see finishOpenSets).
            editor.update((x) => endWorkout(finishOpenSets(x, now.getTime()), now));
            setNow(Date.now());
            void editor.flush().then(backUpSoon);
          }}
        >
          End workout
        </button>
        {!editor.persisted.value && (
          <p id="end-hint" class="hint">
            {startHint(d)}
          </p>
        )}
      </div>
    );
  }

  if (resumable) {
    const minutesLeft = Math.ceil(resumeRemainingMs(d, now) / 60_000);
    return (
      <div class="workout-end">
        <p class="ended">
          Ended at {d.endTime} · {formatTimeRange(d).split(' · ')[1]}
          {place && <> · {place}</>}
        </p>
        <button
          type="button"
          class="button"
          onClick={() => {
            editor.update((x) => resumeWorkout(x, Date.now()));
            void editor.flush();
          }}
        >
          Resume
        </button>
        <p class="hint">
          You can resume for {minutesLeft} more minute{minutesLeft === 1 ? '' : 's'}.
        </p>
      </div>
    );
  }

  return (
    <div class="workout-end">
      <label class="end-time">
        <span>Ended</span>
        <input
          type="time"
          value={d.endTime}
          onChange={(e) => {
            const endTime = e.currentTarget.value;
            // Clearing it would un-end the workout, which is only possible through Resume.
            if (isValidTime(endTime)) editor.update((x) => ({ ...x, endTime }));
          }}
        />
      </label>
      <p class="hint">
        {formatTimeRange(d)}
        {place && <> · {place}</>}
      </p>
    </div>
  );
}
