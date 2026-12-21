import type { ExerciseDraft } from '../model/draft';
import { changeType, isFresh, mapExercise } from '../model/edit';
import type { ExerciseType } from '../model/types';
import type { Editor } from '../state/editor';
import { settings } from '../state/settings';
import { Segmented } from './Segmented';

const TYPES = [
  { value: 'weights', label: 'Weights' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'hiit', label: 'HIIT' },
] as const satisfies readonly { value: ExerciseType; label: string }[];

/**
 * Weights / Cardio / HIIT switch for an exercise. Only shown while nothing has been entered
 * into it, since switching would otherwise throw entered data away. Picking a type (even
 * the current one) stops a known name from changing it.
 */
export function TypeToggle({ editor, exercise }: { editor: Editor; exercise: ExerciseDraft }) {
  if (!isFresh(exercise)) return null;
  return (
    <Segmented
      class="type-toggle"
      label="Exercise type"
      options={TYPES}
      value={exercise.type}
      onPick={(type) => {
        const card = `[data-exercise-id="${exercise.id}"]`;
        const hadFocus = document.activeElement?.closest(`${card} .type-toggle`) != null;
        editor.update((d) =>
          mapExercise(d, exercise.id, (e) => changeType(e, type, settings.value.defaultUnit, true)),
        );
        // A new type replaces the whole card; keep keyboard focus on the toggle.
        if (hadFocus) {
          requestAnimationFrame(() =>
            document
              .querySelector<HTMLInputElement>(`${card} .type-toggle input[value="${type}"]`)
              ?.focus(),
          );
        }
      }}
    />
  );
}
