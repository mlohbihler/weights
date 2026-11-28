import type { ExerciseDraft } from '../model/draft';
import { changeType, isFresh, mapExercise } from '../model/edit';
import type { ExerciseType } from '../model/types';
import type { Editor } from '../state/editor';
import { DEFAULT_UNIT } from '../state/settings';

/**
 * Weights / Cardio switch for an exercise. Only shown while nothing has been entered
 * into it, since switching would otherwise throw entered data away.
 */
export function TypeToggle({ editor, exercise }: { editor: Editor; exercise: ExerciseDraft }) {
  if (!isFresh(exercise)) return null;
  const pick = (type: ExerciseType) =>
    editor.update((d) =>
      mapExercise(d, exercise.id, (e) => changeType(e, type, DEFAULT_UNIT, true)),
    );
  return (
    <div class="type-toggle" role="radiogroup" aria-label="Exercise type">
      {(['weights', 'cardio'] as const).map((type) => (
        <button
          key={type}
          type="button"
          role="radio"
          aria-checked={exercise.type === type}
          class={exercise.type === type ? 'selected' : ''}
          onClick={() => pick(type)}
        >
          {type === 'weights' ? 'Weights' : 'Cardio'}
        </button>
      ))}
    </div>
  );
}
