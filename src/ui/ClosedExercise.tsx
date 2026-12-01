import type { ComponentChildren } from 'preact';

interface Props {
  name: string;
  /** Short summary after the name, e.g. "3 sets" or "12:30". */
  summary: string;
  onOpen: () => void;
  /** The read-only rows (sets or intervals). */
  children?: ComponentChildren;
}

/**
 * An exercise closed with Done: its name, a short summary and read-only rows, with no
 * controls. The header is one button that reopens it.
 */
export function ClosedExercise({ name, summary, onOpen, children }: Props) {
  const title = name.trim() || 'New exercise';
  return (
    <section class="exercise-card closed" aria-label={title}>
      <button type="button" class="closed-head" aria-expanded={false} onClick={onOpen}>
        <span class="closed-name">{title}</span>
        <span class="closed-summary">{summary}</span>
        <span class="closed-edit">Edit</span>
      </button>
      {children}
    </section>
  );
}
