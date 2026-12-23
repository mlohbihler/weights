import type { ComponentChildren } from 'preact';
import { Icon } from './Icon';

interface Props {
  name: string;
  /** Short summary after the name, e.g. "3 sets" or "12:30"; undefined if not started yet. */
  summary: string | undefined;
  onOpen: () => void;
  /** Removes the exercise; given for one not started yet, which has no other way to it. */
  onRemove?: () => void;
  /** The read-only rows (sets or intervals). */
  children?: ComponentChildren;
}

/**
 * An exercise closed with Done, or not started yet: its name, a short summary and read-only
 * rows (none before it's started, so it's a single line). The header is one button that
 * opens it; one not started yet also has a ✕ to remove it.
 */
export function ClosedExercise({ name, summary, onOpen, onRemove, children }: Props) {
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
      {onRemove && (
        <button
          type="button"
          class="icon-button small closed-remove"
          aria-label={`Remove ${title}`}
          onClick={onRemove}
        >
          <Icon name="close" size={18} />
        </button>
      )}
      {children}
    </section>
  );
}
