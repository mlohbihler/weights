import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

interface StepperProps {
  value: string;
  placeholder: string;
  inputMode: 'numeric' | 'decimal';
  /** Accessible names for the field and the two buttons. */
  label: string;
  lessLabel: string;
  moreLabel: string;
  onInput: (value: string) => void;
  /** −1 for the − button, +1 for +. */
  onStep: (direction: -1 | 1) => void;
  class?: string;
}

/** A number field with − / + buttons either side (see StepButton). */
export function Stepper(props: StepperProps) {
  return (
    <div class={`stepper ${props.class ?? ''}`}>
      <StepButton label={props.lessLabel} onStep={() => props.onStep(-1)}>
        −
      </StepButton>
      <input
        type="text"
        inputMode={props.inputMode}
        pattern={props.inputMode === 'numeric' ? '[0-9]*' : undefined}
        value={props.value}
        placeholder={props.placeholder}
        aria-label={props.label}
        onInput={(e) => props.onInput(e.currentTarget.value)}
      />
      <StepButton label={props.moreLabel} onStep={() => props.onStep(1)}>
        +
      </StepButton>
    </div>
  );
}

/** Wait this long before a held − / + starts repeating, then repeat at this interval. */
const HOLD_DELAY_MS = 450;
const HOLD_REPEAT_MS = 110;

/**
 * A − / + button that steps once per tap and keeps stepping while held. Pointer presses
 * don't take focus, so the on-screen keyboard stays as it was.
 */
export function StepButton({
  label,
  onStep,
  children,
}: {
  label: string;
  onStep: () => void;
  children: ComponentChildren;
}) {
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const repeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const stop = () => {
    clearTimeout(delay.current);
    clearInterval(repeat.current);
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      class="step"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        onStep();
        stop();
        delay.current = setTimeout(() => {
          repeat.current = setInterval(onStep, HOLD_REPEAT_MS);
        }, HOLD_DELAY_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      // Keyboard activation (Enter/Space) arrives as a click with detail 0.
      onClick={(e) => {
        if (e.detail === 0) onStep();
      }}
    >
      {children}
    </button>
  );
}
