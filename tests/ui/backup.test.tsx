// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BACKUP_KEY, backUp, backupConfig, disconnectBackup } from '../../src/backup/backup';
import { getDb } from '../../src/db/instance';
import { deleteWorkout, saveWorkout } from '../../src/db/workouts';
import { SETTINGS_KEY, settings } from '../../src/state/settings';
import { Settings } from '../../src/ui/Settings';

const HOST = 'my-space.nyc3.digitaloceanspaces.com';
/** The pretend Space: what it holds, and how it answers. */
const objects = new Map<string, string>();
let refuse: { status: number; code: string } | 'offline' | null = null;
let puts = 0;

beforeEach(async () => {
  objects.clear();
  refuse = null;
  puts = 0;
  disconnectBackup();
  localStorage.clear();
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe(`https://${HOST}`);
    expect(JSON.stringify([input, init.headers, init.body])).not.toContain('s3cret');
    if (refuse === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
    if (refuse) {
      const xml = `<Error><Code>${refuse.code}</Code></Error>`;
      return Promise.resolve(new Response(xml, { status: refuse.status }));
    }
    const key = url.pathname.slice(1);
    if (init.method === 'PUT') {
      puts++;
      objects.set(key, init.body as string);
      return Promise.resolve(new Response(''));
    }
    if (key) return Promise.resolve(new Response(objects.get(key)));
    const items = [...objects.keys()].map(
      (k) =>
        `<Contents><Key>${k}</Key><LastModified>2026-12-24T18:00:00Z</LastModified></Contents>`,
    );
    return Promise.resolve(
      new Response(
        `<ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`,
      ),
    );
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const save = async (id: string) =>
  saveWorkout(await getDb(), { id, date: '2026-12-01', startTime: '18:00', exercises: [] });

async function connect() {
  render(<Settings />);
  await userEvent.type(screen.getByLabelText('Space address'), `https://${HOST}`);
  await userEvent.type(screen.getByLabelText('Access key'), 'KEY');
  await userEvent.type(screen.getByLabelText('Secret key'), 's3cret');
  await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
}

describe('backup', () => {
  it('connects, backs up, and restores a deleted workout', async () => {
    await save('w');
    await connect();
    await screen.findByRole('button', { name: 'Back up now' });
    await waitFor(() => expect(backupConfig.value?.lastAt).toBeGreaterThan(0));
    const [key] = [...objects.keys()];
    expect(key).toMatch(/^weights\/\d{4}-\d\d-\d\d-\w{8}\.json$/);
    // The key stays out of the backup itself.
    expect(objects.get(key ?? '')).not.toContain('KEY');

    await deleteWorkout(await getDb(), 'w');
    await userEvent.click(screen.getByRole('button', { name: 'Restore…' }));
    await screen.findByLabelText('Backup to restore');
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(async () => expect(await (await getDb()).get('workouts', 'w')).toBeTruthy());
    await waitFor(() =>
      expect(screen.getByText('Workouts').nextElementSibling?.textContent).toBe('1'),
    );
  });

  it("keeps nothing when it can't connect, and says why", async () => {
    refuse = { status: 403, code: 'SignatureDoesNotMatch' };
    await connect();
    expect((await screen.findByRole('alert')).textContent).toContain("secret key doesn't match");
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
    refuse = 'offline';
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('CORS'));
    expect(screen.getByLabelText('Secret key')).toHaveProperty('value', 's3cret');
  });

  it('uploads only when something changed, and never an empty log', async () => {
    await connect();
    await screen.findByRole('button', { name: 'Back up now' });
    await backUp();
    expect(puts).toBe(0);
    await save('w');
    await Promise.all([backUp(), backUp()]);
    expect(puts).toBe(1);
    await save('x');
    await backUp();
    expect(puts).toBe(2);
    // Same day, same device: the same file.
    expect(objects.size).toBe(1);
  });

  it('a failed backup shows in Settings and is tried again', async () => {
    await connect();
    await screen.findByRole('button', { name: 'Back up now' });
    await save('w');
    refuse = { status: 403, code: 'AccessDenied' };
    await backUp();
    expect((await screen.findByRole('alert')).textContent).toContain("isn't allowed");
    refuse = null;
    await backUp();
    expect(puts).toBe(1);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('restores settings only where none have been changed', async () => {
    await save('w');
    settings.value = { ...settings.value, defaultUnit: 'lb' };
    await connect();
    await waitFor(() => expect(objects.size).toBe(1));
    settings.value = { ...settings.value, defaultUnit: 'kg' };
    const restore = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'Restore…' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Restore' }));
      await screen.findByRole('button', { name: 'Back up now' });
    };
    localStorage.setItem(SETTINGS_KEY, '{}');
    await restore();
    expect(settings.value.defaultUnit).toBe('kg');
    localStorage.removeItem(SETTINGS_KEY);
    await restore();
    expect(settings.value.defaultUnit).toBe('lb');
  });

  it('disconnecting forgets the key', async () => {
    await connect();
    await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    const buttons = screen.getAllByRole('button', { name: 'Disconnect' });
    await userEvent.click(buttons[buttons.length - 1] as HTMLElement);
    expect(await screen.findByLabelText('Space address')).toBeTruthy();
    expect(localStorage.getItem(BACKUP_KEY)).toBeNull();
  });
});
