// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { LAST_ROUTE_KEY, launchHash, navigate, route } from '../../src/router';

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

describe('launchHash', () => {
  const launch = (o: Partial<Parameters<typeof launchHash>[1]>) =>
    launchHash('#/workout/from-safari', { standalone: true, reload: false, saved: null, ...o });

  it('a fresh home-screen launch reopens the last page shown, or the list', () => {
    expect(launch({ saved: '#/workout/abc' })).toBe('#/workout/abc');
    expect(launch({ saved: '#/settings' })).toBe('#/settings');
    expect(launch({})).toBe('');
    expect(launch({ saved: '#/nope' })).toBe('');
  });

  it('keeps the address in a browser tab and on a reload (Update)', () => {
    expect(launch({ standalone: false, saved: '#/' })).toBe('#/workout/from-safari');
    expect(launch({ reload: true, saved: '#/' })).toBe('#/workout/from-safari');
  });
});

describe('remembering the page', () => {
  it('saves each page shown', async () => {
    navigate('/settings', { replace: true });
    expect(localStorage.getItem(LAST_ROUTE_KEY)).toBe('#/settings');
    navigate('/workout/xyz');
    await new Promise((r) => setTimeout(r, 0));
    expect(localStorage.getItem(LAST_ROUTE_KEY)).toBe('#/workout/xyz');
  });
});
