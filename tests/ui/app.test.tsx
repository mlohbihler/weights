// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/app';
import { getDb } from '../../src/db/instance';
import { saveWorkout } from '../../src/db/workouts';
import { navigate } from '../../src/router';

beforeEach(async () => {
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  navigate('/', { replace: true });
});

describe('App', () => {
  it('the workout list links to Settings, and Settings links back', async () => {
    render(<App />);
    const settingsLink = await screen.findByRole('link', { name: 'Settings' });
    expect(settingsLink.getAttribute('href')).toBe('#/settings');
    await userEvent.click(settingsLink);
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'Back to workouts' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Weights' })).toBeTruthy();
  });

  it('a new page takes focus to its heading and names the document', async () => {
    render(<App />);
    const settingsLink = await screen.findByRole('link', { name: 'Settings' });
    settingsLink.focus();
    await userEvent.click(settingsLink); // the link goes away with the old page
    const heading = await screen.findByRole('heading', { level: 1, name: 'Settings' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toBe('Settings · Weights');

    await userEvent.click(screen.getByRole('link', { name: 'Back to workouts' }));
    const home = await screen.findByRole('heading', { level: 1, name: 'Weights' });
    await waitFor(() => expect(document.activeElement).toBe(home));
    expect(document.title).toBe('Weights');
  });

  it('the workout list shows where each workout was done', async () => {
    const home = { id: 'h', name: 'Home' };
    const w = { id: 'w', date: '2026-11-27', startTime: '18:00', locationId: 'h', exercises: [] };
    await saveWorkout(await getDb(), w, 1, home);
    render(<App />);
    const card = await screen.findByRole('link', { name: /Home/ });
    expect(card.querySelector('.card-day')?.textContent).toMatch(/27.* · Home$/);
  });

  it('an unknown address says so', () => {
    navigate('/nope', { replace: true });
    render(<App />);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });
});
