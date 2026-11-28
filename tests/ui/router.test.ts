// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { navigate, route } from '../../src/router';

describe('navigate', () => {
  it('replace updates the route and URL without adding a history entry', () => {
    navigate('/', { replace: true });
    const before = history.length;
    navigate('/workout/abc', { replace: true });
    expect(location.hash).toBe('#/workout/abc');
    expect(route.value).toEqual({ name: 'workout', id: 'abc' });
    expect(history.length).toBe(before);
  });

  it('a normal navigation follows the hash change', async () => {
    navigate('/', { replace: true });
    navigate('/workout/new');
    await new Promise((r) => setTimeout(r, 0)); // hashchange is async
    expect(route.value).toEqual({ name: 'newWorkout' });
  });
});
