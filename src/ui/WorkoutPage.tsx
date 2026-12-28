import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import type { Db } from '../db/schema';
import { findPreviousWorkout, getWorkout, listLocations } from '../db/workouts';
import { copyExercisesFrom, newWorkoutDraft, type WorkoutDraft } from '../model/draft';
import { toDraft } from '../model/validate';
import { hasNavigated, navigate } from '../router';
import { createEditor, type Editor as EditorStore } from '../state/editor';
import { Editor } from './Editor';
import { dismissToast, showToast } from './toastStore';

/**
 * A new workout, at the location used last (the most recent workout that has one) and
 * starting with the exercises of the last workout there (see copyExercisesFrom).
 */
async function newDraft(db: Db): Promise<WorkoutDraft> {
  const draft = newWorkoutDraft(new Date());
  try {
    const [location] = await listLocations(db);
    if (location) draft.location = location;
  } catch (e) {
    console.error('Could not read the last location', e);
  }
  try {
    return copyExercisesFrom(
      draft,
      await findPreviousWorkout(db, [draft.date, draft.startTime, draft.id], draft.location?.id),
    );
  } catch (e) {
    // Starting empty is better than not starting.
    console.error('Could not read the last workout', e);
    return draft;
  }
}

/** Saves and closes an editor; says so if the save failed (it keeps retrying). */
function leave(editor: EditorStore) {
  void editor.dispose().then(() => {
    if (editor.status.value === 'error') {
      showToast("Couldn't save the workout. Trying again…", undefined, 8000);
    }
  });
}

/**
 * Loads (or, without an id, creates) a workout and shows the editor. When a new
 * workout is first saved the URL becomes #/workout/<id>; this component stays mounted
 * across that change (the app renders both routes from one element), so the in-progress
 * draft, including incomplete rows, and focus are kept.
 */
export function WorkoutPage({ id }: { id?: string }) {
  const [editor, setEditor] = useState<EditorStore | null>(null);
  const [notFound, setNotFound] = useState(false);
  /** The editor this page owns (disposed on unmount or when replaced). */
  const current = useRef<EditorStore | null>(null);
  const unmounted = useRef(false);

  // Layout effect: registered as the page mounts, so leaving at any moment disposes the
  // editor (saving pending edits). A plain effect could still be pending at that point.
  useLayoutEffect(
    () => () => {
      unmounted.current = true;
      dismissToast();
      if (current.current) leave(current.current);
    },
    [],
  );

  useEffect(() => {
    if (current.current && id !== undefined && current.current.draft.value.id === id) return;
    setNotFound(false);
    let live = true;
    const stillWanted = () => live && !unmounted.current;
    void (async () => {
      const db = await getDb();
      // Don't create an editor nobody will show (and so nobody would dispose).
      if (!stillWanted()) return;
      let created: EditorStore;
      if (id === undefined) {
        const draft = await newDraft(db);
        if (!stillWanted()) return;
        created = createEditor(db, draft, {
          existing: false,
          onFirstSave: (newId) => navigate(`/workout/${newId}`, { replace: true }),
        });
      } else {
        const w = await getWorkout(db, id);
        if (!stillWanted()) return;
        if (!w) {
          // Opened straight onto a missing workout (a stale home-screen icon or link):
          // show the list. Reached from inside the app, say it's gone.
          if (hasNavigated()) setNotFound(true);
          else navigate('/', { replace: true });
          return;
        }
        const location = w.locationId ? await db.get('locations', w.locationId) : undefined;
        if (!stillWanted()) return;
        created = createEditor(db, toDraft(w, location), { existing: true });
      }
      const previous = current.current;
      current.current = created;
      setEditor(created);
      // Moving to another workout: save and close the one being left.
      if (previous) leave(previous);
    })();
    return () => {
      live = false;
    };
    // Only reacts to the route's id; the editor for the same id is kept.
  }, [id]);

  if (notFound) {
    return (
      <section class="empty">
        <h1>Workout not found</h1>
        <p>It may have been deleted.</p>
        <a class="button" href="#/">
          Back to workouts
        </a>
      </section>
    );
  }
  if (!editor) return <p class="status delayed">Loading…</p>;
  return <Editor editor={editor} />;
}
