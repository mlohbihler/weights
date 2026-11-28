import { useEffect, useState } from 'preact/hooks';
import { getDb } from '../db/instance';
import { countWorkouts } from '../db/workouts';
import type { Unit } from '../model/types';
import { settings, updateSettings, WEIGHT_STEP_CHOICES } from '../state/settings';
import { formatVersion } from '../version';
import { PageHeader } from './PageHeader';
import { Segmented } from './Segmented';

const UNITS = [
  { value: 'kg', label: 'kg' },
  { value: 'lb', label: 'lb' },
] as const satisfies readonly { value: Unit; label: string }[];

/** Settings (#/settings): the default unit, the weight step per unit, and version info. */
export function Settings() {
  const s = settings.value;
  const [count, setCount] = useState<number | null>(null);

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
  }, []);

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
          Workouts are stored only in this browser on this device, so clearing its data for this
          site deletes them.
        </p>
      </section>
    </>
  );
}

function StepRow({ unit, label, value }: { unit: Unit; label: string; value: number }) {
  const id = `step-${unit}`;
  const offered = WEIGHT_STEP_CHOICES[unit];
  // A saved step that isn't offered (e.g. from a later version) is still shown.
  const choices = offered.includes(value) ? offered : [...offered, value].sort((a, b) => a - b);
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
