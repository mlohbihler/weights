import { useId } from 'preact/hooks';

interface Props<T extends string> {
  /** Accessible name of the group, e.g. "Exercise type". */
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  /** Called with the option tapped or selected, including the one already selected. */
  onPick: (value: T) => void;
  /** Id of an element describing the choice. */
  describedBy?: string;
  class?: string;
}

/**
 * A segmented control built from native radio buttons, so arrow keys, focus and screen
 * readers behave as for any radio group.
 */
export function Segmented<T extends string>(props: Props<T>) {
  const { label, options, value, onPick, describedBy } = props;
  const name = useId();
  return (
    <div
      class={`segmented ${props.class ?? ''}`}
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
    >
      {options.map((o) => (
        <label key={o.value} class={o.value === value ? 'selected' : ''}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={o.value === value}
            onChange={() => onPick(o.value)}
            // A tap on the selected option fires no change event, but still counts as a
            // choice (e.g. the exercise type, which a known name would otherwise reset).
            onClick={() => {
              if (o.value === value) onPick(o.value);
            }}
          />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}
