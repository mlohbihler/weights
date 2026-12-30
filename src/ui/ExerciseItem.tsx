import { useEffect } from 'preact/hooks';
import type { ExerciseDraft } from '../model/draft';
import { changeType, findSameName, mapExercise, resolveDuplicate } from '../model/edit';
import type { ExerciseName } from '../model/types';
import { nameKey } from '../model/validate';
import type { Editor } from '../state/editor';
import { settings } from '../state/settings';
import { AutoHeight } from './AutoHeight';
import { CardioCard } from './CardioCard';
import { ExerciseCard } from './ExerciseCard';
import { showToast } from './toastStore';

/** Wait this long after the name stops changing before applying its type. */
const TYPE_DELAY_MS = 400;

interface Props {
  editor: Editor;
  exercise: ExerciseDraft;
  /** Known exercise names (the name cache), most recent first. */
  names: ExerciseName[];
  /** Reloads `names` (called when a name field's suggestions open). */
  reloadNames: () => void;
}

/**
 * Shows the card for the exercise's type. When the name matches a known exercise, the
 * exercise takes that exercise's type, as long as nothing has been entered yet and the
 * user hasn't picked the type themselves.
 */
export function ExerciseItem({ editor, exercise, names, reloadNames }: Props) {
  const key = nameKey(exercise.name);
  const known = key ? names.find((n) => n.key === key) : undefined;

  useEffect(() => {
    if (!known || known.type === exercise.type || exercise.typeChosen) return;
    const timer = setTimeout(() => {
      // Already in the workout: this card is about to give way to it (see onCommitName).
      if (findSameName(editor.draft.value, exercise.id)) return;
      // The card is replaced when the type changes; keep the cursor in the name field.
      const active = document.activeElement;
      const wasTyping =
        active instanceof HTMLInputElement &&
        active.classList.contains('exercise-name') &&
        active.closest(`[data-exercise-id="${exercise.id}"]`) !== null;
      editor.update((d) =>
        mapExercise(d, exercise.id, (e) =>
          changeType(e, known.type, settings.value.defaultUnit, false, measureOf(known)),
        ),
      );
      if (wasTyping) {
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(
            `[data-exercise-id="${exercise.id}"] .exercise-name`,
          );
          input?.focus();
          input?.setSelectionRange(input.value.length, input.value.length);
        });
      }
    }, TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [known, exercise.type, exercise.typeChosen, exercise.id, editor]);

  // A known HIIT exercise also brings its time or distance, until the user picks one or
  // a set is started (after which switching would change what the entries mean).
  const knownMeasure = known && measureOf(known);
  useEffect(() => {
    if (exercise.type !== 'hiit' || !knownMeasure || knownMeasure === exercise.measure) return;
    if (exercise.measureChosen || exercise.sets.length > 0) return;
    const timer = setTimeout(() => {
      editor.update((d) =>
        mapExercise(d, exercise.id, (e) =>
          e.type === 'hiit' && !e.measureChosen && e.sets.length === 0
            ? { ...e, measure: knownMeasure }
            : e,
        ),
      );
    }, TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  });

  // Picking a suggestion applies its type straight away (typing waits TYPE_DELAY_MS).
  const onPickName = (picked: ExerciseName) => {
    if (exercise.typeChosen || picked.type === exercise.type) return;
    if (findSameName(editor.draft.value, exercise.id)) return;
    editor.update((d) =>
      mapExercise(d, exercise.id, (e) =>
        changeType(e, picked.type, settings.value.defaultUnit, false, measureOf(picked)),
      ),
    );
  };

  // Each exercise is in a workout only once: naming a second one goes to the first.
  const onCommitName = (previous: string) => {
    const found = resolveDuplicate(editor.draft.value, exercise.id, previous);
    if (!found) return;
    editor.update(() => found.draft);
    const name = found.existing.name.trim();
    if (found.merged)
      showToast(
        `Moved the ${found.existing.type === 'hiit' ? 'intervals' : 'sets'} to ${name}, already in this workout`,
      );
    else if (!found.removed) showToast(`${name} is already in this workout`);
    scrollToExercise(found.existing.id);
  };
  const cardProps = { editor, names, onNamesOpen: reloadNames, onPickName, onCommitName };

  return (
    <div data-exercise-id={exercise.id}>
      {/* Opening, closing, sets collapsing and drops coming and going all ease in height. */}
      <AutoHeight>
        {exercise.type === 'cardio' ? (
          <CardioCard {...cardProps} exercise={exercise} />
        ) : (
          <ExerciseCard {...cardProps} exercise={exercise} />
        )}
      </AutoHeight>
    </div>
  );
}

/** Scrolls to an exercise's card and focuses its main button, once the next render is done. */
function scrollToExercise(id: string) {
  requestAnimationFrame(() => {
    const card = document.querySelector<HTMLElement>(`[data-exercise-id="${id}"]`);
    if (!card) return;
    card.querySelector<HTMLElement>('.closed-head, .start-set')?.focus({ preventScroll: true });
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
  });
}

/** A known HIIT exercise's time or distance, for when an exercise takes its type. */
const measureOf = (n: ExerciseName) => (n.type === 'hiit' ? n.measure : undefined);
