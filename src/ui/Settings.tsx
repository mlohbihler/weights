import { useEffect, useState } from 'preact/hooks';
import { backupConfig } from '../backup/backup';
import { getDb } from '../db/instance';
import { countWorkouts } from '../db/workouts';
import type { Unit } from '../model/types';
import {
  DROP_REPS_CHOICES,
  FIRST_SET_REPS_CHOICES,
  settings,
  updateSettings,
  WEIGHT_STEP_CHOICES,
} from '../state/settings';
import { formatVersion } from '../version';
import { BackupSettings } from './BackupSettings';
import { PageHeader } from './PageHeader';
import { Segmented } from './Segmented';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const satisfies readonly { value: Unit; label: string }[];

/**
 * Settings (#/settings): the default unit, the weight step per unit, the reps in a new
 * drop, backups, and version info.
 */
export function Settings() {
  const s = settings.value;
  const [count, setCount] = useState<number | null>(null);
  /** Goes up when a backup is restored, to count the workouts again. */
  const [restores, setRestores] = useState(0);

  useEffect(() => {
    let live = true;
    getDb()
      .then(countWorkouts)
      .then(
        (n) => live && setCount(n),
        (e: unknown) => console.error('Could not count workouts', e),
      );
    return () => {
      live = false;
    };
  }, [restores]);

  return (
    <>
      <PageHeader title="Settings" back />

      <section class="settings-group" aria-labelledby="unit-title">
        <h2 id="unit-title" class="group-title">
          Default unit
        </h2>
        <div class="settings-list">
          <div class="settings-row">
            <span>New exercises</span>
            <Segmented
              label="Default unit"
              options={UNITS}
              value={s.defaultUnit}
              onPick={(defaultUnit) => updateSettings({ defaultUnit })}
              describedBy="unit-hint"
            />
          </div>
        </div>
        <p id="unit-hint" class="hint">
          For exercises you haven't logged before. The others keep the unit they were last logged
          in.
        </p>
      </section>

      <section class="settings-group" aria-labelledby="step-title">
        <h2 id="step-title" class="group-title">
          Weight step
        </h2>
        <div class="settings-list">
          <StepRow unit="kg" label="Kilograms" value={s.weightStep.kg} />
          <StepRow unit="lb" label="Pounds" value={s.weightStep.lb} />
        </div>
        <p id="step-hint" class="hint">
          How much one tap of − or + changes a weight.
        </p>
      </section>

      <section class="settings-group" aria-labelledby="drop-title">
        <h2 id="drop-title" class="group-title">
          Reps
        </h2>
        <div class="settings-list">
          <div class="settings-row">
            <label for="first-set-reps">Reps in a first set</label>
            <select
              id="first-set-reps"
              value={String(s.firstSetReps)}
              aria-describedby="drop-hint"
              onChange={(e) => updateSettings({ firstSetReps: Number(e.currentTarget.value) })}
            >
              {withSaved(FIRST_SET_REPS_CHOICES, s.firstSetReps).map((c) => (
                <option key={c} value={String(c)}>
                  {c === 0 ? 'Leave empty' : c}
                </option>
              ))}
            </select>
          </div>
          <div class="settings-row">
            <label for="drop-reps">Reps in a new drop</label>
            <select
              id="drop-reps"
              value={String(s.dropReps)}
              aria-describedby="drop-hint"
              onChange={(e) => updateSettings({ dropReps: Number(e.currentTarget.value) })}
            >
              {withSaved(DROP_REPS_CHOICES, s.dropReps).map((c) => (
                <option key={c} value={String(c)}>
                  {c === 0 ? 'Leave empty' : c}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p id="drop-hint" class="hint">
          Filled in for you: the first set of an exercise, and each drop added with + drop. Later
          sets start with the previous set's reps.
        </p>
      </section>

      <BackupSettings onRestored={() => setRestores((n) => n + 1)} />

      <section class="settings-group" aria-labelledby="about-title">
        <h2 id="about-title" class="group-title">
          About
        </h2>
        <dl class="settings-list">
          <div class="settings-row">
            <dt>Version</dt>
            <dd>{formatVersion(__APP_VERSION__, new Date(__BUILT_AT__))}</dd>
          </div>
          <div class="settings-row">
            <dt>Workouts</dt>
            <dd>{count === null ? '…' : count.toLocaleString()}</dd>
          </div>
        </dl>
        <p class="hint">
          {backupConfig.value
            ? 'Workouts are stored in this browser on this device, and backed up to your Space.'
            : 'Workouts are stored only in this browser on this device, so clearing its data for this site deletes them.'}
        </p>
      </section>
    </>
  );
}

/** The offered choices, plus the saved value if it isn't one (e.g. from a later version). */
function withSaved(offered: readonly number[], value: number): readonly number[] {
  return offered.includes(value) ? offered : [...offered, value].sort((a, b) => a - b);
}

function StepRow({ unit, label, value }: { unit: Unit; label: string; value: number }) {
  const id = `step-${unit}`;
  const choices = withSaved(WEIGHT_STEP_CHOICES[unit], value);
  return (
    <div class="settings-row">
      <label for={id}>{label}</label>
      <select
        id={id}
        value={String(value)}
        aria-describedby="step-hint"
        onChange={(e) => {
          const step = Number(e.currentTarget.value);
          updateSettings({ weightStep: { ...settings.value.weightStep, [unit]: step } });
        }}
      >
        {choices.map((c) => (
          <option key={c} value={String(c)}>
            {c} {unit}
          </option>
        ))}
      </select>
    </div>
  );
}
