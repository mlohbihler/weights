import { signal } from '@preact/signals';
import { getDb } from '../db/instance';
import { localDate } from '../model/time';
import { settings, SETTINGS_KEY, updateSettings } from '../state/settings';
import { showToast } from '../ui/toastStore';
import { formatBackup, parseBackup, readContents, restoreWorkouts } from './file';
import {
  getObject,
  listObjects,
  parseSpaceAddress,
  putObject,
  sha256,
  type SpacesAccount,
  type SpacesObject,
} from './spaces';

/** Where the connection is saved, in localStorage: on this device only, never in a backup. */
export const BACKUP_KEY = 'weights:backup';

/** Backups go here in the Space, so it can hold other things too. */
const PREFIX = 'weights/';

export interface BackupConfig extends SpacesAccount {
  /** Tells this device's backups from another's, so neither overwrites the other's. */
  device: string;
  /** Epoch ms of the last backup. */
  lastAt?: number;
  /** Hash of what the last backup held: nothing is sent while it's unchanged. */
  lastHash?: string;
}

const isString = (v: unknown): v is string => typeof v === 'string' && v !== '';

function loadConfig(): BackupConfig | null {
  try {
    const c = JSON.parse(
      localStorage.getItem(BACKUP_KEY) ?? 'null',
    ) as Partial<BackupConfig> | null;
    if (!c || !isString(c.keyId) || !isString(c.secret) || !isString(c.device)) return null;
    // Checked again, so a damaged value can't send requests anywhere else.
    const host = isString(c.host) ? parseSpaceAddress(c.host) : null;
    if (!host) return null;
    return {
      host,
      keyId: c.keyId,
      secret: c.secret,
      device: c.device,
      ...(typeof c.lastAt === 'number' ? { lastAt: c.lastAt } : {}),
      ...(isString(c.lastHash) ? { lastHash: c.lastHash } : {}),
    };
  } catch {
    return null;
  }
}

/** The connected Space, or null when backups aren't set up. */
export const backupConfig = signal<BackupConfig | null>(loadConfig());
/** Why the last backup failed; null once one works. */
export const backupError = signal<string | null>(null);
export const backingUp = signal(false);

function saveConfig(next: BackupConfig | null) {
  // Stored first: if it can't be, connecting fails rather than being forgotten later.
  if (next) localStorage.setItem(BACKUP_KEY, JSON.stringify(next));
  else localStorage.removeItem(BACKUP_KEY);
  backupConfig.value = next;
}

/** Another tab or window connected, disconnected or backed up. */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === BACKUP_KEY || e.key === null) backupConfig.value = loadConfig();
  });
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/**
 * Checks that the Space can be read with these details, then keeps them on this device
 * and makes the first backup. Throws an Error with a message for the user if it can't.
 */
export async function connectBackup(address: string, keyId: string, secret: string): Promise<void> {
  const host = parseSpaceAddress(address);
  if (!host) {
    throw new Error('The address should look like my-space.nyc3.digitaloceanspaces.com.');
  }
  if (!keyId.trim() || !secret.trim()) throw new Error('Enter the access key and secret key.');
  const account = { host, keyId: keyId.trim(), secret: secret.trim() };
  await listObjects(account, PREFIX);
  backupError.value = null;
  saveConfig({ ...account, device: crypto.randomUUID().slice(0, 8) });
  await backUp();
}

/** Forgets the Space and its key on this device. Backups already made stay in the Space. */
export function disconnectBackup(): void {
  backupError.value = null;
  saveConfig(null);
}

let running: Promise<void> | undefined;

/**
 * Uploads a backup if anything changed since the last one (or `force`). There's one file
 * per device per day, replaced through the day, so earlier days can be gone back to.
 * Never rejects: a failure is left in backupError, and the next call tries again.
 */
export function backUp({ force = false } = {}): Promise<void> {
  // One at a time. A call during another waits, then checks for changes made since.
  const run = (running ?? Promise.resolve()).then(() => upload(force));
  running = run;
  return run;
}

async function upload(force: boolean): Promise<void> {
  const config = backupConfig.value;
  if (!config) return;
  try {
    const contents = await readContents(await getDb(), settings.value);
    // An empty log isn't worth a backup (e.g. a new phone, before restoring to it).
    if (contents.workouts.length === 0) return;
    const hash = await sha256(JSON.stringify(contents));
    if (!force && hash === config.lastHash) {
      backupError.value = null;
      return;
    }
    backingUp.value = true;
    const now = new Date();
    await putObject(
      config,
      `${PREFIX}${localDate(now)}-${config.device}.json`,
      formatBackup(contents, now),
    );
    backupError.value = null;
    // Unless it was disconnected, or connected elsewhere, meanwhile.
    if (backupConfig.value?.device === config.device) {
      saveConfig({ ...config, lastAt: now.getTime(), lastHash: hash });
    }
  } catch (e) {
    console.error('Backup failed', e);
    // Disconnected meanwhile: nothing to report.
    if (backupConfig.value?.device === config.device) backupError.value = messageOf(e);
  } finally {
    backingUp.value = false;
  }
}

/** Backups in the Space, from any device, newest first. */
export async function listBackups(): Promise<SpacesObject[]> {
  const config = backupConfig.value;
  if (!config) return [];
  return (await listObjects(config, PREFIX)).filter((o) => o.key.endsWith('.json'));
}

/**
 * Restores a backup (see restoreWorkouts), and its settings if none have been changed on
 * this device. Resolves to how many workouts were added or updated.
 */
export async function restoreBackup(key: string): Promise<number> {
  const config = backupConfig.value;
  if (!config) return 0;
  const contents = parseBackup(await getObject(config, key));
  const restored = await restoreWorkouts(await getDb(), contents.workouts);
  if (localStorage.getItem(SETTINGS_KEY) === null) updateSettings(contents.settings);
  return restored;
}

/** Leaving a workout saves it in the background; give that time to finish first. */
const SETTLE_MS = 2000;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Failing for this long is worth interrupting for; a gym with no signal isn't. */
const STALE_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Backs up shortly, if backups are set up. Calls close together make one backup. Failures
 * show in Settings, and as a message once there's been no backup for a few days.
 */
export function backUpSoon(): void {
  if (!backupConfig.value) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!navigator.onLine) return;
    void backUp().then(() => {
      const lastAt = backupConfig.value?.lastAt ?? 0;
      if (backupError.value && Date.now() - lastAt > STALE_MS) {
        showToast("Backups aren't working. See Settings.");
      }
    });
  }, SETTLE_MS);
}
