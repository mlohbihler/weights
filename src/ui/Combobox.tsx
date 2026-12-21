import { useId, useMemo, useRef, useState } from 'preact/hooks';
import { filterNames, splitMatch } from '../model/filterNames';
import type { ExerciseName } from '../model/types';
import { nameKey } from '../model/validate';

interface Props {
  value: string;
  /** Known names, most recently used first. */
  names: readonly ExerciseName[];
  onInput: (value: string) => void;
  /** Called after a suggestion is picked (onInput has already been called with its name). */
  onPick?: (name: ExerciseName) => void;
  /**
   * Called when the user finishes with the field (leaves it, picks, or presses Enter), with
   * the value it had when they entered it.
   */
  onCommit?: (previous: string) => void;
  /** Called when the list opens, e.g. to refresh `names`. */
  onOpen?: () => void;
  placeholder?: string;
  label: string;
  class?: string;
}

/**
 * Exercise name field with suggestions, following the ARIA 1.2 combobox pattern
 * (list autocomplete). Suggestions open on focus (most recent names) and narrow as you
 * type; any new name can be typed. Arrow keys move through the list, Enter picks, Escape
 * closes. Picking with the mouse/finger uses pointerdown so the field doesn't lose focus.
 */
export function Combobox(props: Props) {
  const { value, names, onInput, onPick, onCommit, onOpen, placeholder, label } = props;
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  /** The value when the field got focus. */
  const before = useRef(value);

  const options = useMemo(() => {
    const found = filterNames(names, value);
    // Nothing to offer if the only suggestion is what's already typed.
    const only = found[0];
    return found.length === 1 && only && only.key === nameKey(value) ? [] : found;
  }, [names, value]);
  const expanded = open && options.length > 0;

  function show() {
    if (!open) onOpen?.();
    setOpen(true);
  }

  function pick(option: ExerciseName) {
    onInput(option.name);
    onPick?.(option);
    setOpen(false);
    setActive(-1);
    // A pick means the name is done: close the on-screen keyboard.
    input.current?.blur();
  }

  function onKeyDown(e: KeyboardEvent) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        show();
        setActive((i) => (options.length ? (i + 1) % options.length : -1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        show();
        setActive((i) => (options.length ? (i <= 0 ? options.length - 1 : i - 1) : -1));
        break;
      case 'Enter': {
        const option = expanded ? options[active] : undefined;
        if (option) {
          e.preventDefault();
          pick(option);
        } else {
          setOpen(false);
          onCommit?.(before.current);
        }
        break;
      }
      case 'Escape':
        if (expanded) {
          e.preventDefault();
          setOpen(false);
          setActive(-1);
        }
        break;
    }
  }

  return (
    <div class={`combobox ${props.class ?? ''}`}>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && active >= 0 ? `${listId}-${active}` : undefined}
        autocomplete="off"
        autocapitalize="words"
        enterKeyHint="done"
        class="exercise-name"
        value={value}
        placeholder={placeholder}
        onFocus={(e) => {
          before.current = e.currentTarget.value;
          show();
        }}
        onClick={show}
        onBlur={(e) => {
          setOpen(false);
          setActive(-1);
          // Still the active element: the whole window lost focus, not just the field.
          if (document.activeElement !== e.currentTarget) onCommit?.(before.current);
        }}
        onInput={(e) => {
          onInput(e.currentTarget.value);
          setActive(-1);
          show();
        }}
        onKeyDown={onKeyDown}
      />
      <ul
        id={listId}
        role="listbox"
        aria-label={`${label} suggestions`}
        class="combobox-list"
        hidden={!expanded}
      >
        {expanded &&
          options.map((option, i) => {
            const [before, match, after] = splitMatch(option.name, value);
            return (
              <li
                key={option.key}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                class={i === active ? 'active' : ''}
                onPointerDown={(e) => {
                  e.preventDefault(); // keep focus in the input
                  pick(option);
                }}
              >
                <span class="option-name">
                  {before}
                  {match && <mark>{match}</mark>}
                  {after}
                </span>
                <span class="option-meta">
                  {option.type === 'weights'
                    ? option.unit
                    : option.type === 'hiit'
                      ? 'HIIT'
                      : 'cardio'}
                </span>
              </li>
            );
          })}
      </ul>
    </div>
  );
}
