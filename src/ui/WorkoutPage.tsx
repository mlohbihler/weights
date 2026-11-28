import { useEffect, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { getWorkout } from '../db/workouts';
import { newWorkoutDraft } from '../model/draft';
import { toDraft } from '../model/validate';
import { navigate } from '../router';
import { createEditor, type Editor as EditorStore } from '../state/editor';
import { Editor } from './Editor';
import { dismissToast } from './toastStore';

/**
 * Loads (or, without an id, creates) a workout and shows the editor. When a new
 * workout is first saved the URL becomes #/workout/<id>; this component stays mounted
 * across that change (the app renders both routes from one element), so the in-progress
 * draft, including incomplete rows, and focus are kept.
 */
export function WorkoutPage({ id }: { id?: string }) {
  const [editor, setEditor] = useState<EditorStore | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (editor && id !== undefined && editor.draft.value.id === id) return;
    let live = true;
    let created: EditorStore | undefined;
    void (async () => {
      const db = await getDb();
      if (id === undefined) {
        created = createEditor(db, newWorkoutDraft(new Date()), {
          existing: false,
          onFirstSave: (newId) => navigate(`/workout/${newId}`, { replace: true }),
        });
      } else {
        const w = await getWorkout(db, id);
        if (!live) return;
        if (!w) {
          setNotFound(true);
          return;
        }
        created = createEditor(db, toDraft(w), { existing: true });
      }
      if (live) setEditor(created);
    })();
    return () => {
      live = false;
    };
    // Only reacts to the route's id; an existing editor for the same id is kept.
  }, [id]);

  // Save pending edits when leaving the page.
  useEffect(() => {
    if (!editor) return;
    return () => {
      dismissToast();
      void editor.dispose();
    };
  }, [editor]);

  if (notFound) {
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
  if (!editor) return <p class="status">Loading…</p>;
  return <Editor editor={editor} />;
}
