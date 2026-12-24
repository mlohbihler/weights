import { useState } from 'preact/hooks';
import {
  backingUp,
  backUp,
  backupConfig,
  backupError,
  connectBackup,
  disconnectBackup,
  listBackups,
  restoreBackup,
} from '../backup/backup';
import type { SpacesObject } from '../backup/spaces';
import { ConfirmDialog } from './ConfirmDialog';
import { showToast } from './toastStore';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const when = (d: Date | number) =>
  new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** The Backup section of Settings: connecting a DigitalOcean Space, then its backups. */
export function BackupSettings({ onRestored }: { onRestored: () => void }) {
  return (
    <section class="settings-group" aria-labelledby="backup-title">
      <h2 id="backup-title" class="group-title">
        Backup
      </h2>
      {backupConfig.value ? <Connected onRestored={onRestored} /> : <Connect />}
    </section>
  );
}

function Connect() {
  const [address, setAddress] = useState('');
  const [keyId, setKeyId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect() {
    setBusy(true);
    setError(null);
    try {
      await connectBackup(address, keyId, secret);
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void connect();
      }}
    >
      <div class="settings-list">
        <Field
          id="backup-address"
          label="Space address"
          placeholder="my-space.nyc3.digitaloceanspaces.com"
          value={address}
          onInput={setAddress}
        />
        <Field id="backup-key" label="Access key" value={keyId} onInput={setKeyId} />
        <Field id="backup-secret" label="Secret key" value={secret} onInput={setSecret} hidden />
      </div>
      {error && (
        <p class="hint backup-error" role="alert">
          {error}
        </p>
      )}
      <div class="backup-actions">
        <button type="submit" class="button primary" disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </div>
      <p class="hint">
        Backs up workouts and settings to a private DigitalOcean Space. The key is kept in this
        browser, where other pages on {location.hostname} could read it, so use one that can only
        reach this Space.
      </p>
    </form>
  );
}

function Field(props: {
  id: string;
  label: string;
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  /** Hides what's typed. */
  hidden?: boolean;
}) {
  const common = {
    id: props.id,
    value: props.value,
    placeholder: props.placeholder,
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    onInput: (e: { currentTarget: HTMLInputElement }) => props.onInput(e.currentTarget.value),
  } as const;
  return (
    <div class="settings-row stacked">
      <label for={props.id}>{props.label}</label>
      {props.hidden ? <input {...common} type="password" /> : <input {...common} type="text" />}
    </div>
  );
}

function Connected({ onRestored }: { onRestored: () => void }) {
  const [backups, setBackups] = useState<SpacesObject[] | null>(null);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const config = backupConfig.value;
  if (!config) return null;
  const problem = error ?? backupError.value;

  async function attempt(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const findBackups = () =>
    attempt(async () => {
      const found = await listBackups();
      setBackups(found);
      setPicked(found[0]?.key ?? '');
    });

  const restore = () =>
    attempt(async () => {
      const n = await restoreBackup(picked);
      setBackups(null);
      showToast(
        n === 0
          ? 'Nothing to restore: everything in it is already here'
          : `Restored ${n} workout${n === 1 ? '' : 's'}`,
      );
      onRestored();
    });

  return (
    <>
      <dl class="settings-list">
        <div class="settings-row">
          <dt>Space</dt>
          <dd class="backup-space">{config.host.split('.')[0]}</dd>
        </div>
        <div class="settings-row">
          <dt>Last backup</dt>
          <dd>
            {backingUp.value ? 'Backing up…' : config.lastAt ? when(config.lastAt) : 'None yet'}
          </dd>
        </div>
        {backups && backups.length > 0 && (
          <div class="settings-row stacked">
            <dt>
              <label for="backup-pick">Backup to restore</label>
            </dt>
            <dd>
              <select
                id="backup-pick"
                value={picked}
                onChange={(e) => setPicked(e.currentTarget.value)}
              >
                {backups.map((b) => (
                  <option key={b.key} value={b.key}>
                    {when(b.modified)}
                  </option>
                ))}
              </select>
            </dd>
          </div>
        )}
      </dl>
      {problem && (
        <p class="hint backup-error" role="alert">
          {problem}
        </p>
      )}
      {backups?.length === 0 && <p class="hint">There are no backups in this Space yet.</p>}
      <div class="backup-actions">
        {backups && backups.length > 0 ? (
          <>
            <button
              type="button"
              class="button primary"
              disabled={busy}
              onClick={() => void restore()}
            >
              Restore
            </button>
            <button type="button" class="button" disabled={busy} onClick={() => setBackups(null)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              class="button"
              disabled={busy || backingUp.value}
              onClick={() => void attempt(() => backUp({ force: true }))}
            >
              Back up now
            </button>
            <button type="button" class="button" disabled={busy} onClick={() => void findBackups()}>
              Restore…
            </button>
            <button type="button" class="link" disabled={busy} onClick={() => setConfirming(true)}>
              Disconnect
            </button>
          </>
        )}
      </div>
      <p class="hint">
        {backups && backups.length > 0
          ? 'Adds workouts that are missing here and updates older ones. Nothing is removed, but workouts you deleted since that backup come back.'
          : 'Backs up by itself when a workout ends or you leave it, and when the app opens, if anything has changed.'}
      </p>
      {confirming && (
        <ConfirmDialog
          title="Disconnect backup?"
          message="Backups stop and this device forgets the key. Backups already made stay in the Space."
          confirmLabel="Disconnect"
          onCancel={() => setConfirming(false)}
          onConfirm={disconnectBackup}
        />
      )}
    </>
  );
}
