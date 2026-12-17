import type { ComponentChildren } from 'preact';

interface Props {
  name: string;
  /** Short summary after the name, e.g. "3 sets" or "12:30"; undefined if not started yet. */
  summary: string | undefined;
  onOpen: () => void;
  /** The read-only rows (sets or intervals). */
  children?: ComponentChildren;
}

/**
 * An exercise closed with Done, or not started yet: its name, a short summary and read-only
 * rows (none before it's started, so it's a single line), with no controls. The header is
 * one button that opens it.
 */
export function ClosedExercise({ name, summary, onOpen, children }: Props) {
  const title = name.trim() || 'New exercise';
  return (
    <section
      class={`exercise-card closed ${summary === undefined ? 'unstarted' : ''}`}
      aria-label={title}
    >
      <button type="button" class="closed-head" aria-expanded={false} onClick={onOpen}>
        <span class="closed-name">{title}</span>
        {summary !== undefined && <span class="closed-summary">{summary}</span>}
        <span class="closed-edit">{summary === undefined ? 'Open' : 'Edit'}</span>
      </button>
      {children}
    </section>
  );
}
