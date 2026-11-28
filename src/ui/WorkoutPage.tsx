import { useEffect, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { deleteWorkout, getWorkout } from '../db/workouts';
import { formatDay, formatTimeRange } from '../model/format';
import { formatDuration } from '../model/parse';
import type { Workout } from '../model/types';
import { navigate } from '../router';
import { ConfirmDialog } from './ConfirmDialog';

/**
 * Read-only view of a saved workout with its menu (Delete). Milestone 4 replaces the
 * body with the editor; the header, menu and confirmed delete stay.
 */
export function WorkoutPage({ id }: { id: string }) {
  const [workout, setWorkout] = useState<Workout | null | undefined>(undefined);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let live = true;
    void getDb()
      .then((db) => getWorkout(db, id))
      .then((w) => {
        if (live) setWorkout(w ?? null);
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (workout === undefined) return <p class="status">Loading…</p>;
  if (workout === null) {
    return (
      <section class="empty">
        <h2>Workout not found</h2>
        <p>It may have been deleted.</p>
        <a class="button" href="#/">
          Back to workouts
        </a>
      </section>
    );
  }

  const label = `${formatDay(workout.date)}, ${workout.startTime}`;

  async function confirmDelete() {
    setConfirming(false);
    await deleteWorkout(await getDb(), id);
    navigate('/', { replace: true });
  }

  return (
    <article class="workout">
      <header class="workout-header">
        <a class="back" href="#/" aria-label="Back to workouts">
          ‹
        </a>
        <div class="workout-title">
          <h2>{formatDay(workout.date)}</h2>
          <p>
            {formatTimeRange(workout)}
            {!workout.endTime && <span class="badge">In progress</span>}
          </p>
        </div>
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
      </header>

      <p class="notice">Editing arrives in the next milestone.</p>

      {workout.exercises.map((e) => (
        <section key={e.id} class="exercise">
          <h3>
            {e.name} <span class="unit">{e.type === 'weights' ? e.unit : e.metric}</span>
          </h3>
          <ol>
            {e.type === 'weights'
              ? e.sets.map((set, i) => (
                  <li key={i}>{set.segments.map((s) => `${s.reps} at ${s.weight}`).join(', ')}</li>
                ))
              : e.intervals.map((iv, i) => (
                  <li key={i}>
                    {formatDuration(iv.seconds)} at {iv.value}
                  </li>
                ))}
          </ol>
        </section>
      ))}

      {confirming && (
        <ConfirmDialog
          title="Delete workout?"
          message={`Delete the workout from ${label}? This can't be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => void confirmDelete()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </article>
  );
}
