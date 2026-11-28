import { useEffect, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { listNames } from '../db/names';
import { deleteWorkout } from '../db/workouts';
import { newWeightExercise } from '../model/draft';
import { canResume, endWorkout, resumeRemainingMs, resumeWorkout } from '../model/endWindow';
import { addExercise } from '../model/edit';
import { formatDay, formatTimeRange } from '../model/format';
import { isValidDate, isValidTime } from '../model/time';
import type { ExerciseName } from '../model/types';
import type { Editor as EditorStore, SaveStatus } from '../state/editor';
import { DEFAULT_UNIT } from '../state/settings';
import { navigate } from '../router';
import { ConfirmDialog } from './ConfirmDialog';
import { ExerciseCard } from './ExerciseCard';

const STATUS_TEXT: Record<SaveStatus, string> = {
  new: 'Not saved yet',
  incomplete: 'Not saved: needs a named exercise',
  saving: 'Saving…',
  saved: 'Saved ✓',
  error: "Couldn't save",
};

export function Editor({ editor }: { editor: EditorStore }) {
  const d = editor.draft.value;
  const [names, setNames] = useState<ExerciseName[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    void getDb().then(listNames).then(setNames);
  }, []);

  async function confirmDelete() {
    setConfirming(false);
    await editor.dispose({ save: false });
    await deleteWorkout(await getDb(), d.id);
    navigate('/', { replace: true });
  }

  const status = editor.status.value;

  return (
    <article class="workout">
      <header class="workout-header">
        <a class="back" href="#/" aria-label="Back to workouts">
          ‹
        </a>
        <div class="workout-title">
          <h2>{isValidDate(d.date) ? formatDay(d.date) : 'Workout'}</h2>
          <p class={`save-status ${status}`} aria-live="polite">
            {STATUS_TEXT[status]}
          </p>
        </div>
        {editor.persisted.value && (
          <div class="menu">
            <button
              type="button"
              class="icon-button"
              aria-label="Workout menu"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              ⋯
            </button>
            {menuOpen && (
              <ul class="menu-list" role="menu">
                <li role="none">
                  <button
                    type="button"
                    role="menuitem"
                    class="danger-text"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirming(true);
                    }}
                  >
                    Delete workout…
                  </button>
                </li>
              </ul>
            )}
          </div>
        )}
      </header>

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

      <datalist id="exercise-names">
        {names.map((n) => (
          <option key={n.key} value={n.name} />
        ))}
      </datalist>

      {d.exercises.map((e) =>
        e.type === 'weights' ? (
          <ExerciseCard key={e.id} editor={editor} exercise={e} />
        ) : (
          <section key={e.id} class="exercise-card">
            <h3>
              {e.name} <span class="unit">{e.metric}</span>
            </h3>
            <ol class="readonly">
              {e.intervals.map((iv) => (
                <li key={iv.id}>
                  {iv.duration} at {iv.value}
                </li>
              ))}
            </ol>
            <p class="hint">Cardio editing arrives in the next milestone.</p>
          </section>
        ),
      )}

      <button
        type="button"
        class="button add-exercise"
        onClick={() => editor.update((x) => addExercise(x, newWeightExercise(DEFAULT_UNIT)))}
      >
        + Add exercise
      </button>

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

/** End workout / Resume (for 10 minutes) / editable end time afterwards. */
function WorkoutEnd({ editor }: { editor: EditorStore }) {
  const d = editor.draft.value;
  const [now, setNow] = useState(Date.now());
  const resumable = canResume(d, now);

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
          class="button primary end"
          disabled={!editor.persisted.value}
          onClick={() => {
            editor.update((x) => endWorkout(x, new Date()));
            setNow(Date.now());
            void editor.flush();
          }}
        >
          End workout
        </button>
        {!editor.persisted.value && <p class="hint">Add an exercise to start the workout.</p>}
      </div>
    );
  }

  if (resumable) {
    const minutesLeft = Math.ceil(resumeRemainingMs(d, now) / 60_000);
    return (
      <div class="workout-end">
        <p class="ended">
          Ended at {d.endTime} · {formatTimeRange(d).split(' · ')[1]}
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
      <p class="hint">{formatTimeRange(d)}</p>
    </div>
  );
}
