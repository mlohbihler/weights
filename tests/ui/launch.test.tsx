// @vitest-environment jsdom
// Its own file so the app has not changed page yet, as when it has just been opened.
import { render, screen, waitFor } from '@testing-library/preact';
import { expect, it } from 'vitest';
import { hasNavigated, route } from '../../src/router';
import { WorkoutPage } from '../../src/ui/WorkoutPage';

it('opening the app straight onto a missing workout shows the list instead', async () => {
  expect(hasNavigated()).toBe(false);
  history.replaceState(null, '', '#/workout/gone');
  const { unmount } = render(<WorkoutPage id="gone" />);
  await waitFor(() => expect(location.hash).toBe('#/'));
  expect(route.value).toEqual({ name: 'history' });
  expect(screen.queryByText('Workout not found')).toBeNull();
  unmount();
});
