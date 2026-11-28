import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Icon } from './Icon';

interface Props {
  /** The page's h1, also used for the document title. */
  title: string;
  /** Shows a back link to the workout list. */
  back?: boolean;
  /** A line under the title, e.g. the save status. */
  subtitle?: ComponentChildren;
  /** Buttons on the right. */
  children?: ComponentChildren;
  /** The larger title of the home screen. */
  large?: boolean;
}

/** The header at the top of each screen: optional back link, title, and actions. */
export function PageHeader({ title, back, subtitle, children, large }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);

  // On arriving at a page, focus goes to its heading if the old page took the focus with
  // it (or nothing had it), so screen readers announce the new page and keyboard users
  // continue from the top of it.
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body) heading.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    document.title = title === 'Weights' ? title : `${title} · Weights`;
  }, [title]);

  return (
    <header class={`page-header ${large ? 'large' : ''}`}>
      {back && (
        <a class="back" href="#/" aria-label="Back to workouts">
          <Icon name="back" size={26} />
        </a>
      )}
      <div class="page-title">
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {subtitle}
      </div>
      {children}
    </header>
  );
}
