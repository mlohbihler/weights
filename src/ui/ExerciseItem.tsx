import { useEffect } from 'preact/hooks';
import type { ExerciseDraft } from '../model/draft';
import { changeType, mapExercise } from '../model/edit';
import type { ExerciseName } from '../model/types';
import { nameKey } from '../model/validate';
import type { Editor } from '../state/editor';
import { DEFAULT_UNIT } from '../state/settings';
import { CardioCard } from './CardioCard';
import { ExerciseCard } from './ExerciseCard';

/** Wait this long after the name stops changing before applying its type. */
const TYPE_DELAY_MS = 400;

interface Props {
  editor: Editor;
  exercise: ExerciseDraft;
  /** Known exercise names (the name cache), for the type default. */
  names: ExerciseName[];
}

/**
 * Shows the card for the exercise's type. When the name matches a known exercise, the
 * exercise takes that exercise's type, as long as nothing has been entered yet and the
 * user hasn't picked the type themselves.
 */
export function ExerciseItem({ editor, exercise, names }: Props) {
  const key = nameKey(exercise.name);
  const known = key ? names.find((n) => n.key === key) : undefined;

  useEffect(() => {
    if (!known || known.type === exercise.type || exercise.typeChosen) return;
    const timer = setTimeout(() => {
      // The card is replaced when the type changes; keep the cursor in the name field.
      const active = document.activeElement;
      const wasTyping =
        active instanceof HTMLInputElement &&
        active.classList.contains('exercise-name') &&
        active.closest(`[data-exercise-id="${exercise.id}"]`) !== null;
      editor.update((d) =>
        mapExercise(d, exercise.id, (e) => changeType(e, known.type, DEFAULT_UNIT, false)),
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

  return (
    <div data-exercise-id={exercise.id}>
      {exercise.type === 'weights' ? (
        <ExerciseCard editor={editor} exercise={exercise} />
      ) : (
        <CardioCard editor={editor} exercise={exercise} />
      )}
    </div>
  );
}
