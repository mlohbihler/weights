import { useEffect, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { findPreviousWorkout, listLocations } from '../db/workouts';
import { newId } from '../model/draft';
import { isUntouchedCopy, replaceCopies } from '../model/edit';
import type { Location } from '../model/types';
import { nameKey, normalizeName } from '../model/validate';
import type { Editor } from '../state/editor';
import { dismissToast } from './toastStore';

/** The select's value for "New location…". */
const NEW = 'new';

/**
 * Where the workout is done: one of the known locations, none, or a new one typed in. A new
 * workout takes the exercises of the last workout at the location picked.
 */
export function LocationField({ editor }: { editor: Editor }) {
  const { location } = editor.draft.value;
  const [known, setKnown] = useState<Location[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void getDb()
      .then(listLocations)
      // Keeps any added here while this was loading.
      .then((found) => setKnown((now) => merge(found, now)))
      .catch((e: unknown) => console.error('Could not read locations', e));
  }, []);
  const locations = location ? merge(known, [location]) : known;

  async function choose(next: Location | undefined) {
    if (next?.id === editor.draft.value.location?.id) return;
    // An Undo for the exercises of the location being left no longer fits.
    dismissToast();
    editor.update((x) => {
      const moved = { ...x };
      if (next) moved.location = next;
      else delete moved.location;
      return moved;
    });
    const d = editor.draft.value;
    // Only a workout being started: a finished or reopened one keeps what it has.
    if (d.endTime || (editor.persisted.value && !d.exercises.some(isUntouchedCopy))) return;
    try {
      const before = [d.date, d.startTime, d.id] as const;
      const previous = await findPreviousWorkout(await getDb(), [...before], next?.id);
      editor.update((x) => (x.location?.id === next?.id ? replaceCopies(x, previous) : x));
    } catch (e) {
      console.error('Could not read the last workout there', e);
    }
  }

  function add(typed: string) {
    setAdding(false);
    const name = normalizeName(typed);
    if (!name) return;
    const same = locations.find((l) => nameKey(l.name) === nameKey(name));
    const next = same ?? { id: newId(), name };
    setKnown((now) => merge(now, [next]));
    void choose(next);
  }

  return (
    <label class="location">
      <span>Location</span>
      {adding ? (
        <input
          type="text"
          placeholder="e.g. Home or a gym"
          autocapitalize="words"
          autocomplete="off"
          enterKeyHint="done"
          ref={focusOnce}
          onBlur={(e) => add(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = '';
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }}
        />
      ) : (
        <select
          value={location?.id ?? ''}
          onChange={(e) => {
            const { value } = e.currentTarget;
            if (value === NEW) setAdding(true);
            else void choose(locations.find((l) => l.id === value));
          }}
        >
          <option value="">None</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          <option value={NEW}>New location…</option>
        </select>
      )}
    </label>
  );
}

/** Stable, so it only runs when the field appears. */
const focusOnce = (el: HTMLInputElement | null) => el?.focus();

/** `a`, then those in `b` that it doesn't have. */
const merge = (a: Location[], b: Location[]) => [
  ...a,
  ...b.filter((l) => !a.some((x) => x.id === l.id)),
];
