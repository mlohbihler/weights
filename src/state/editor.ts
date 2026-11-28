import { signal, type Signal } from '@preact/signals';
import { requestPersistentStorage } from '../db/persist';
import type { Db } from '../db/schema';
import { saveWorkout } from '../db/workouts';
import type { WorkoutDraft } from '../model/draft';
import { samePersisted, toPersistable } from '../model/validate';
import type { WorkoutData } from '../model/types';

/**
 * - new: never saved and nothing saveable yet
 * - incomplete: saved before, but the current draft can't be saved (e.g. an invalid date)
 * - saving / saved / error: as they say
 */
export type SaveStatus = 'new' | 'incomplete' | 'saving' | 'saved' | 'error';

export interface Editor {
  draft: Signal<WorkoutDraft>;
  status: Signal<SaveStatus>;
  /** Whether the workout exists in the database. */
  persisted: Signal<boolean>;
  /** Applies an edit and schedules an autosave. */
  update(fn: (d: WorkoutDraft) => WorkoutDraft): void;
  /** Saves now (if anything changed) and resolves when done. */
  flush(): Promise<void>;
  /**
   * Stops autosaving. With save: false (used before deleting the workout) pending changes
   * are dropped; resolves once any save already in flight has finished.
   */
  dispose(opts?: { save?: boolean }): Promise<void>;
}

export interface EditorOptions {
  /** True when the draft was loaded from the database. */
  existing: boolean;
  debounceMs?: number;
  /** Called after the first successful save of a new workout. */
  onFirstSave?: (id: string) => void;
}

const active = new Set<Editor>();

/** How many editors are open (not yet disposed). For tests: catches leaked editors. */
export function activeEditorCount(): number {
  return active.size;
}

/** Saves pending edits in every open editor (e.g. before reloading for an update). */
export async function flushAllEditors(): Promise<void> {
  await Promise.all([...active].map((e) => e.flush()));
}

/**
 * Holds the draft being edited and autosaves it: each edit (re)starts a short timer;
 * when it fires, the saveable part of the draft is written if it differs from what was
 * last saved. Saves run one at a time, and are flushed when the page is hidden.
 */
export function createEditor(db: Db, initial: WorkoutDraft, opts: EditorOptions): Editor {
  const { existing, debounceMs = 300, onFirstSave } = opts;
  const draft = signal(initial);
  const persisted = signal(existing);
  const status = signal<SaveStatus>(existing ? 'saved' : 'new');
  let lastSaved: WorkoutData | null = existing
    ? toPersistable(initial, { allowEmpty: true })
    : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let chain: Promise<void> = Promise.resolve();
  let disposed = false;

  async function saveNow(): Promise<void> {
    if (disposed) return;
    // Once saved, a workout stays saveable with no exercises (see toPersistable).
    const data = toPersistable(draft.value, { allowEmpty: persisted.value });
    if (!data) {
      status.value = persisted.value ? 'incomplete' : 'new';
      return;
    }
    if (samePersisted(data, lastSaved)) {
      status.value = 'saved';
      return;
    }
    status.value = 'saving';
    try {
      await saveWorkout(db, data);
      lastSaved = data;
      const first = !persisted.value;
      persisted.value = true;
      // Edits made while saving will be saved by the save they scheduled.
      if (status.value === 'saving') status.value = 'saved';
      if (first) {
        void requestPersistentStorage();
        onFirstSave?.(data.id);
      }
    } catch (e) {
      console.error('Autosave failed', e);
      status.value = 'error';
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer);
    chain = chain.then(saveNow);
    return chain;
  }

  const onHide = () => {
    if (document.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  const inBrowser = typeof document !== 'undefined';
  if (inBrowser) {
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
  }

  const editor: Editor = {
    draft,
    status,
    persisted,
    update(fn) {
      if (disposed) return;
      draft.value = fn(draft.value);
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), debounceMs);
    },
    flush,
    async dispose({ save = true } = {}) {
      if (inBrowser) {
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', onPageHide);
      }
      active.delete(editor);
      if (save) await flush();
      disposed = true;
      clearTimeout(timer);
      await chain;
    },
  };
  active.add(editor);
  return editor;
}
