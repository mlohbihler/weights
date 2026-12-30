// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { saveWorkout } from '../../src/db/workouts';
import { newCardioExercise, newWeightExercise, type WorkoutDraft } from '../../src/model/draft';
import type { ExerciseName, HiitMeasure } from '../../src/model/types';
import { toDraft, toPersistable } from '../../src/model/validate';
import { createEditor, type Editor } from '../../src/state/editor';
import { DEFAULT_SETTINGS, settings } from '../../src/state/settings';
import { ExerciseItem } from '../../src/ui/ExerciseItem';
import { Toast } from '../../src/ui/Toast';
import { dismissToast } from '../../src/ui/toastStore';

function Harness({ editor, names = [] }: { editor: Editor; names?: ExerciseName[] }) {
  return (
    <>
      {editor.draft.value.exercises.map((e) => (
        <ExerciseItem
          key={e.id}
          editor={editor}
          exercise={e}
          names={names}
          reloadNames={() => {}}
        />
      ))}
      <Toast />
    </>
  );
}

/** Chest press with a finished drop set and a started second set. */
function twoSets(): WorkoutDraft {
  return {
    id: 'w',
    date: '2026-11-27',
    startTime: '18:00',
    endTime: '',
    exercises: [
      {
        id: 'e',
        name: 'Chest press',
        type: 'weights',
        unit: 'kg',
        unitChosen: true,
        typeChosen: true,
        sets: [
          {
            id: 's1',
            startedAt: 1_000,
            endedAt: 2_000,
            done: true, // finished when set 2 started
            segments: [
              { id: 'g1', reps: '8', weight: '110' },
              { id: 'g2', reps: '4', weight: '97.5' },
            ],
          },
          { id: 's2', startedAt: 3_000, segments: [{ id: 'g3', reps: '', weight: '97.5' }] },
        ],
      },
    ],
  };
}

let editor: Editor;
beforeEach(async () => {
  // Let a focus move queued for the next frame by the previous test (focusLater) happen
  // now, rather than steal focus in this one (the exercise ids are the same).
  await new Promise((r) => requestAnimationFrame(r));
  dismissToast();
  const db = await getDb();
  await db.clear('workouts');
  await db.clear('exerciseNames');
});

const rows = () => [...document.querySelectorAll<HTMLElement>('.set')];
const row = (i: number) => {
  const r = rows()[i];
  if (!r) throw new Error(`no set row ${i}`);
  return r;
};
const sets = () => {
  const e = editor.draft.value.exercises[0];
  return e && e.type !== 'cardio' ? e.sets : [];
};
/** Right-click on the set number (a press, then the context menu), as a browser sends it. */
async function openMenu(i: number) {
  const number = within(row(i)).getByRole('button', { name: `Set ${i + 1} options` });
  fireEvent.pointerDown(number, { button: 2 });
  fireEvent.contextMenu(number);
  return within(await screen.findByRole('menu')).getAllByRole('menuitem');
}

describe('set rows', () => {
  beforeEach(async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
  });

  it('only the latest set has controls; earlier sets are a summary, one line per drop', () => {
    expect(row(0).querySelector('.stepper')).toBeNull();
    const lines = [...row(0).querySelectorAll('.summary-part')].map((l) => l.textContent);
    expect(lines).toEqual(['8 at 110 kg', '4 at 97.5 kg']);
    expect(row(0).textContent).not.toContain('↓');
    expect(within(row(1)).getByRole('button', { name: 'Set 2: 1 rep less' })).toBeTruthy();
    expect(within(row(1)).getByLabelText('Set 2 weight in kg')).toHaveProperty('value', '97.5');
  });

  it('+ drop adds a drop with 3 reps and the weight above filled in', async () => {
    await userEvent.click(within(row(1)).getByRole('button', { name: '+ drop' }));
    expect(within(row(1)).getByLabelText('Set 2 drop 1 reps')).toHaveProperty('value', '3');
    expect(within(row(1)).getByLabelText('Set 2 drop 1 weight in kg')).toHaveProperty(
      'value',
      '97.5',
    );
  });

  it('a drop under an empty weight is empty too, with the unit as its placeholder', async () => {
    await userEvent.clear(within(row(1)).getByLabelText('Set 2 weight in kg'));
    await userEvent.click(within(row(1)).getByRole('button', { name: '+ drop' }));
    const drop = within(row(1)).getByLabelText('Set 2 drop 1 weight in kg');
    expect(drop).toHaveProperty('value', '');
    expect(drop.getAttribute('placeholder')).toBe('kg');
  });

  it('only the latest drop has a ✕; removing it (with Undo) passes the ✕ up', async () => {
    const removeButtons = () =>
      within(row(1))
        .queryAllByRole('button', { name: /^Remove drop/ })
        .map((b) => b.getAttribute('aria-label'));
    expect(removeButtons()).toEqual([]);
    await userEvent.click(within(row(1)).getByRole('button', { name: '+ drop' }));
    await userEvent.click(within(row(1)).getByRole('button', { name: '+ drop' }));
    expect(removeButtons()).toEqual(['Remove drop 2 of set 2']);

    await userEvent.click(within(row(1)).getByRole('button', { name: 'Remove drop 2 of set 2' }));
    expect(within(row(1)).queryByLabelText('Set 2 drop 2 reps')).toBeNull();
    expect(removeButtons()).toEqual(['Remove drop 1 of set 2']);

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(within(row(1)).getByLabelText('Set 2 drop 2 reps')).toBeTruthy();
    expect(removeButtons()).toEqual(['Remove drop 2 of set 2']);
  });

  it('only the latest set has a delete ✕, and only while it has no drops; Undo restores', async () => {
    const deleteButtons = () =>
      screen
        .queryAllByRole('button', { name: /^Delete set/ })
        .map((b) => b.getAttribute('aria-label'));
    expect(deleteButtons()).toEqual(['Delete set 2']);

    await userEvent.click(within(row(1)).getByRole('button', { name: '+ drop' }));
    expect(deleteButtons()).toEqual([]);
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Remove drop 1 of set 2' }));
    expect(deleteButtons()).toEqual(['Delete set 2']);

    await userEvent.click(screen.getByRole('button', { name: 'Delete set 2' }));
    expect(rows()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rows()).toHaveLength(2);
  });

  it('the long-press menu offers edit, drop removal and delete for an earlier set', async () => {
    const items = await openMenu(0);
    expect(items.map((b) => b.textContent)).toEqual([
      'Edit set 1',
      'Remove drop 1 (4 at 97.5)',
      'Delete set 1',
      'Cancel',
    ]);
    expect(document.activeElement).toBe(items[0]);
  });

  it('the latest set has no Edit option', async () => {
    const items = await openMenu(1);
    expect(items.map((b) => b.textContent)).toEqual(['Delete set 2', 'Cancel']);
  });

  it('Edit reopens an earlier set with a Done link that closes it again', async () => {
    const [edit] = await openMenu(0);
    await userEvent.click(edit as HTMLElement);
    await waitFor(() => expect(row(0).querySelector('.stepper')).not.toBeNull());
    await userEvent.click(within(row(0)).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(row(0).querySelector('.stepper')).toBeNull());
  });

  it('Delete removes the set, with Undo', async () => {
    const items = await openMenu(0);
    await userEvent.click(items[2] as HTMLElement);
    await waitFor(() => expect(sets().map((s) => s.id)).toEqual(['s2']));
    expect(screen.getByRole('status').textContent).toContain('Removed set 1');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sets().map((s) => s.id)).toEqual(['s1', 's2']));
  });

  it('Remove drop removes just that drop, with Undo', async () => {
    const items = await openMenu(0);
    await userEvent.click(items[1] as HTMLElement);
    await waitFor(() => expect(sets()[0]?.segments.map((g) => g.id)).toEqual(['g1']));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(sets()[0]?.segments.map((g) => g.id)).toEqual(['g1', 'g2']));
  });

  it('a tap on the set number explains the long press', () => {
    fireEvent.click(within(row(0)).getByRole('button', { name: 'Set 1 options' }), { detail: 1 });
    expect(screen.getByRole('status').textContent).toBe('Press and hold a set for more options');
  });

  it('a long press on the set number opens the menu without the tap hint', async () => {
    const number = within(row(0)).getByRole('button', { name: 'Set 1 options' });
    fireEvent.pointerDown(number, { button: 0 });
    fireEvent.contextMenu(number);
    fireEvent.click(number, { detail: 1 });
    expect(await screen.findByRole('menu')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('the menu keeps the focused item when the editor re-renders', async () => {
    const items = await openMenu(0);
    const del = items[2] as HTMLElement;
    del.focus();
    editor.update((d) => ({ ...d })); // e.g. an autosave status change re-renders the card
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(
      within(screen.getByRole('menu')).getAllByRole('menuitem')[2],
    );
  });

  it('Escape or a press outside closes the menu', async () => {
    await openMenu(0);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    await openMenu(0);
    await new Promise((r) => setTimeout(r, 0)); // the outside listener is attached next tick
    fireEvent.pointerDown(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('arrow keys move through the menu; Escape returns focus to the set number', async () => {
    const items = await openMenu(0);
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(document.activeElement).toBe(items[3]); // wrapped round to Cancel
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(
      within(row(0)).getByRole('button', { name: 'Set 1 options' }),
    );
  });

  it('from the keyboard, Enter on the set number opens the menu and Cancel returns', async () => {
    const number = within(row(0)).getByRole('button', { name: 'Set 1 options' });
    number.focus();
    await userEvent.keyboard('{Enter}');
    const menu = await screen.findByRole('menu', { name: 'Set 1 options' });
    expect(screen.queryByRole('status')).toBeNull(); // no "press and hold" hint
    expect(document.activeElement).toBe(within(menu).getAllByRole('menuitem')[0]);
    await userEvent.keyboard('{End}{Enter}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(number);
  });

  it('stepping reps records the set end; stepping weight does not', async () => {
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Set 2: 5 kg less' }));
    await waitFor(() => expect(sets()[1]?.segments[0]?.weight).toBe('92.5'));
    expect(sets()[1]?.endedAt).toBeUndefined();
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Set 2: 1 rep less' }));
    // Empty reps step from the previous set's 8.
    await waitFor(() => expect(sets()[1]?.segments[0]?.reps).toBe('7'));
    expect(sets()[1]?.endedAt).toBeTypeOf('number');
  });
});

describe('Start set', () => {
  it('waits for the last-use lookup, so an immediate tap still gets the defaults', async () => {
    const db = await getDb();
    await saveWorkout(db, {
      id: 'prev',
      date: '2026-11-20',
      startTime: '18:00',
      exercises: [
        {
          id: 'x',
          name: 'Bench',
          type: 'weights',
          unit: 'lb',
          sets: [{ startedAt: 0, endedAt: 1, segments: [{ reps: 8, weight: 185 }] }],
        },
      ],
    });
    editor = createEditor(
      db,
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: 'bench', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    // Tap straight away, well inside the name-settling delay.
    await userEvent.click(screen.getByRole('button', { name: 'Start set 1' }));
    await waitFor(() => expect(sets()).toHaveLength(1));
    const e = editor.draft.value.exercises[0];
    expect(e?.type === 'weights' && e.unit).toBe('lb');
    expect(sets()[0]?.segments[0]?.weight).toBe('185');
  });

  it('adds one set for a double tap made while the lookup runs', async () => {
    editor = createEditor(
      await getDb(),
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: 'Bench', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    const start = screen.getByRole('button', { name: 'Start set 1' });
    fireEvent.click(start, { detail: 1 });
    fireEvent.click(start, { detail: 1 });
    await waitFor(() => expect(sets()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(sets()).toHaveLength(1);
  });
});

describe('max weight', () => {
  it('an unstarted exercise shows its max ever and last starting weight, until a set starts', async () => {
    const db = await getDb();
    const bench = (id: string, date: string, weights: number[]) =>
      saveWorkout(db, {
        id,
        date,
        startTime: '18:00',
        exercises: [
          {
            id: `x-${id}`,
            name: 'Bench',
            type: 'weights',
            unit: 'kg',
            sets: weights.map((weight) => ({
              startedAt: 0,
              endedAt: 1,
              segments: [{ reps: 5, weight }],
            })),
          },
        ],
      });
    await bench('old', '2026-10-01', [90, 102.5]);
    await bench('prev', '2026-11-20', [85, 95]);
    editor = createEditor(
      db,
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: 'bench', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    expect(await screen.findByText('Max 102.5 kg')).toBeTruthy();
    expect(screen.getByText('Last 85 kg')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Start set 1' }));
    await waitFor(() => expect(sets()).toHaveLength(1));
    expect(screen.queryByText(/^(Max|Last) /)).toBeNull();
  });

  it('shows nothing for a name never logged', async () => {
    editor = createEditor(
      await getDb(),
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: 'Bench', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.queryByText(/^(Max|Last) /)).toBeNull();
  });
});

describe('Start set (same tick as the name change)', () => {
  it('uses the name just set, even before the card re-renders', async () => {
    const db = await getDb();
    await saveWorkout(db, {
      id: 'prev',
      date: '2026-11-20',
      startTime: '18:00',
      exercises: [
        {
          id: 'x',
          name: 'Squat',
          type: 'weights',
          unit: 'kg',
          sets: [{ startedAt: 0, endedAt: 1, segments: [{ reps: 5, weight: 140 }] }],
        },
      ],
    });
    editor = createEditor(
      db,
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: '', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    const start = screen.getByRole('button', { name: 'Start set 1' });
    // A pick and a tap in the same tick: no re-render in between.
    editor.update((d) => ({
      ...d,
      exercises: d.exercises.map((e) => ({ ...e, name: 'Squat' })),
    }));
    fireEvent.click(start);
    await waitFor(() => expect(sets()).toHaveLength(1));
    expect(sets()[0]?.segments[0]?.weight).toBe('140');
  });
});

describe('type defaults', () => {
  it('a loaded exercise keeps its type even if the name cache says otherwise', async () => {
    const db = await getDb();
    const loaded = toDraft({
      id: 'w',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [{ id: 'e', name: 'Rower', type: 'weights', unit: 'kg', sets: [] }],
    });
    editor = createEditor(db, loaded, { existing: true });
    const names: ExerciseName[] = [
      {
        locationId: '',
        key: 'rower',
        name: 'Rower',
        type: 'cardio',
        metric: 'level',
        lastUsed: 1,
        useCount: 1,
      },
    ];
    render(<Harness editor={editor} names={names} />);
    await new Promise((r) => setTimeout(r, 600)); // past the type default's delay
    expect(editor.draft.value.exercises[0]?.type).toBe('weights');
  });

  it('a new exercise takes the type of a known name', async () => {
    editor = createEditor(
      await getDb(),
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: 'Rower', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    const names: ExerciseName[] = [
      {
        locationId: '',
        key: 'rower',
        name: 'Rower',
        type: 'cardio',
        metric: 'level',
        lastUsed: 1,
        useCount: 1,
      },
    ];
    render(<Harness editor={editor} names={names} />);
    await waitFor(() => expect(editor.draft.value.exercises[0]?.type).toBe('cardio'), {
      timeout: 1500,
    });
  });
});

describe('HIIT', () => {
  const hiit = (measure: HiitMeasure = 'time'): WorkoutDraft => ({
    id: 'w',
    date: '2026-11-27',
    startTime: '18:00',
    endTime: '',
    exercises: [{ id: 'e', name: 'Rower', type: 'hiit', measure, typeChosen: true, sets: [] }],
  });

  it('intervals are a time at a level; the next one starts with the same', async () => {
    editor = createEditor(await getDb(), hiit(), { existing: false });
    render(<Harness editor={editor} />);
    const card = () => screen.getByRole('region', { name: 'Rower' });
    await userEvent.click(within(card()).getByRole('button', { name: 'Start interval 1' }));
    // Digits are seconds, shown as m:ss once the field is left.
    await userEvent.type(await within(card()).findByLabelText('Interval 1 time'), '130');
    await userEvent.tab();
    expect(within(card()).queryByLabelText('Interval 1 distance')).toBeNull();
    // Time or distance is fixed once there's a set.
    expect(within(card()).getByRole('combobox', { name: 'Time or distance' })).toHaveProperty(
      'disabled',
      true,
    );
    await userEvent.click(within(card()).getByRole('button', { name: 'Interval 1: 1 level more' }));
    expect(within(card()).getByLabelText('Interval 1 time')).toHaveProperty('value', '2:10');
    expect(within(card()).getByLabelText('Interval 1 level')).toHaveProperty('value', '1');
    // No drops in HIIT.
    expect(within(card()).queryByRole('button', { name: '+ drop' })).toBeNull();

    await userEvent.click(within(card()).getByRole('button', { name: 'End interval 1' }));
    expect(
      within(card()).getByRole('button', { name: 'Edit interval 1: 2:10 at level 1' }),
    ).toBeTruthy();
    expect(card().textContent).not.toMatch(/\bsets?\b/i);
    await userEvent.click(within(card()).getByRole('button', { name: /^Start interval 2/ }));
    expect(await within(card()).findByLabelText('Interval 2 time')).toHaveProperty('value', '2:10');
    expect(within(card()).getByLabelText('Interval 2 level')).toHaveProperty('value', '1');
  });

  it('picking distance makes the sets a distance, with no unit', async () => {
    editor = createEditor(await getDb(), hiit(), { existing: false });
    render(<Harness editor={editor} />);
    const card = () => screen.getByRole('region', { name: 'Rower' });
    await userEvent.selectOptions(
      within(card()).getByRole('combobox', { name: 'Time or distance' }),
      'distance',
    );
    await userEvent.click(within(card()).getByRole('button', { name: 'Start interval 1' }));
    await userEvent.type(await within(card()).findByLabelText('Interval 1 distance'), '500');
    expect(within(card()).queryByLabelText('Interval 1 time')).toBeNull();
    await userEvent.type(within(card()).getByLabelText('Interval 1 level'), '10');
    await userEvent.click(within(card()).getByRole('button', { name: 'End interval 1' }));
    await userEvent.click(within(card()).getByRole('button', { name: 'Done' }));
    expect(within(card()).getByRole('button', { name: /^Rower/ }).textContent).toBe(
      'Rower1 intervalEdit',
    );
    expect(
      within(card()).getByRole('button', { name: 'Edit interval 1: 500 at level 10' }),
    ).toBeTruthy();
  });

  it('a set saved with both a time and a distance keeps both', async () => {
    const d = hiit();
    const e = d.exercises[0];
    if (e?.type !== 'hiit') throw new Error('not hiit');
    const segments = [{ id: 'g', reps: '2:10', distance: '450', weight: '8' }];
    e.sets = [{ id: 's', startedAt: 1, endedAt: 2, done: true, segments }];
    editor = createEditor(await getDb(), d, { existing: false });
    render(<Harness editor={editor} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'Edit interval 1: 2:10 · 450 at level 8' }),
    );
    expect(await screen.findByLabelText('Interval 1 time')).toHaveProperty('value', '2:10');
    expect(screen.getByLabelText('Interval 1 distance')).toHaveProperty('value', '450');
  });

  it('an unstarted one shows the level it started at last time, and starts there', async () => {
    const db = await getDb();
    await saveWorkout(db, {
      id: 'prev',
      date: '2026-11-20',
      startTime: '18:00',
      exercises: [
        {
          id: 'x',
          name: 'Rower',
          type: 'hiit',
          measure: 'time',
          sets: [
            { startedAt: 0, endedAt: 1, seconds: 30, level: 8 },
            { startedAt: 2, endedAt: 3, seconds: 30, level: 9 },
          ],
        },
      ],
    });
    editor = createEditor(db, hiit(), { existing: false });
    render(<Harness editor={editor} />);
    expect(await screen.findByText('Last level 8')).toBeTruthy();
    expect(screen.queryByText(/^Max /)).toBeNull();
    // The first set starts at that level.
    await userEvent.click(screen.getByRole('button', { name: 'Start interval 1' }));
    expect(await screen.findByLabelText('Interval 1 level')).toHaveProperty('value', '8');
  });

  it('can be picked with the type toggle', async () => {
    editor = createEditor(
      await getDb(),
      { ...hiit(), exercises: [{ ...newWeightExercise('kg', 'Row'), id: 'e' }] },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    await userEvent.click(screen.getByRole('radio', { name: 'HIIT' }));
    expect(editor.draft.value.exercises[0]).toMatchObject({
      type: 'hiit',
      measure: 'time',
      sets: [],
    });
    expect(screen.queryByRole('combobox', { name: 'Unit' })).toBeNull();
  });
});

describe('cardio', () => {
  it('is one set: a time at a level, then drops, each starting at the level above', async () => {
    editor = createEditor(
      await getDb(),
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ ...newCardioExercise('Bike'), id: 'c', typeChosen: true }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    const card = () => screen.getByRole('region', { name: 'Bike' });
    await userEvent.type(within(card()).getByLabelText('Duration'), '3');
    await userEvent.type(within(card()).getByLabelText('Level'), '10');
    await userEvent.click(within(card()).getByRole('button', { name: '+ drop' }));
    expect(within(card()).getByLabelText('Drop 1 level')).toHaveProperty('value', '10');
    await userEvent.type(within(card()).getByLabelText('Drop 1 duration'), '2');
    await userEvent.click(within(card()).getByRole('button', { name: '+ drop' }));
    // Only the latest drop can be removed, with Undo.
    expect(within(card()).queryByRole('button', { name: 'Remove drop 1' })).toBeNull();
    await userEvent.click(within(card()).getByRole('button', { name: 'Remove drop 2' }));
    expect(within(card()).queryByLabelText('Drop 2 duration')).toBeNull();
    expect(screen.getByText('Total 5:00')).toBeTruthy();

    await userEvent.click(within(card()).getByRole('button', { name: 'Done' }));
    expect(card().textContent).toBe('Bike5:00Edit3:00 at level 102:00 at level 10');
  });

  describe('done before', () => {
    const HINT = /From last time/;
    const bike = (value: number) => ({
      id: 'b',
      name: 'Bike',
      type: 'cardio' as const,
      metric: 'level' as const,
      intervals: [
        { seconds: 600, value },
        { seconds: 300, value: value - 2 },
      ],
    });
    const gym = { id: 'g', name: 'Gym' };
    const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
    /** What would be saved for the exercise. */
    const saved = () => {
      const e = toPersistable(editor.draft.value, { allowEmpty: true })?.exercises[0];
      return e?.type === 'cardio' ? e.intervals : undefined;
    };

    async function open(name = 'Bike') {
      const db = await getDb();
      const at = { startTime: '18:00', exercises: [bike(10)] };
      await saveWorkout(db, { ...at, id: 'old', date: '2026-11-20' });
      await saveWorkout(
        db,
        { ...at, id: 'gym', date: '2026-11-25', locationId: 'g', exercises: [bike(6)] },
        1,
        gym,
      );
      editor = createEditor(
        db,
        {
          id: 'w',
          date: '2026-11-27',
          startTime: '18:00',
          endTime: '',
          exercises: [{ ...newCardioExercise(name), id: 'c', typeChosen: true, planned: true }],
        },
        { existing: false },
      );
      render(<Harness editor={editor} />);
    }

    it('starts with the values from last time there, saved once Done is tapped', async () => {
      await open();
      await screen.findByText(HINT);
      expect(field('Duration').value).toBe('10:00');
      expect(field('Level').value).toBe('10');
      expect(field('Drop 1 duration').value).toBe('5:00');
      expect(field('Drop 1 level').value).toBe('8');
      // Neither opening it nor passing through a field is an entry.
      await userEvent.click(field('Duration'));
      await userEvent.tab();
      expect(saved()).toEqual([]);

      // Another location has its own.
      editor.update((d) => ({ ...d, location: gym }));
      await waitFor(() => expect(field('Level').value).toBe('6'));
      editor.update((d) => ({ ...d, location: { id: 'new', name: 'New' } }));
      await waitFor(() => expect(field('Level').value).toBe(''));
      expect(screen.queryByText(HINT)).toBeNull();
      editor.update((d) => ({ ...d, location: gym }));
      await waitFor(() => expect(field('Level').value).toBe('6'));

      await userEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(saved()).toEqual(bike(6).intervals);
    });

    it('changing a value keeps the rest, and clearing them all stays clear', async () => {
      await open();
      await screen.findByText(HINT);
      await userEvent.clear(field('Level'));
      await userEvent.type(field('Level'), '12');
      expect(screen.queryByText(HINT)).toBeNull();
      expect(saved()).toEqual([
        { seconds: 600, value: 12 },
        { seconds: 300, value: 8 },
      ]);
      for (const f of ['Duration', 'Level', 'Drop 1 duration', 'Drop 1 level']) {
        await userEvent.clear(field(f));
      }
      await new Promise((r) => setTimeout(r, 100));
      expect(field('Duration').value).toBe('');
      expect(saved()).toEqual([]);
    });

    it('fills in once a new exercise is named', async () => {
      await open('');
      await userEvent.type(screen.getByRole('combobox', { name: 'Exercise name' }), 'bike');
      await screen.findByText(HINT, {}, { timeout: 2000 });
      expect(field('Level').value).toBe('10');
      expect(document.activeElement?.className).toContain('exercise-name');
    });
  });
});

describe('settings', () => {
  afterEach(() => {
    settings.value = { ...DEFAULT_SETTINGS };
  });

  it('− / + change the weight by the step set for the unit', async () => {
    settings.value = { ...DEFAULT_SETTINGS, weightStep: { kg: 2.5, lb: 5 } };
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Set 2: 2.5 kg less' }));
    await waitFor(() => expect(sets()[1]?.segments[0]?.weight).toBe('95'));
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Set 2: 2.5 kg more' }));
    await waitFor(() => expect(sets()[1]?.segments[0]?.weight).toBe('97.5'));
  });

  it('+ drop fills in the reps from settings, or leaves them empty', async () => {
    settings.value = { ...DEFAULT_SETTINGS, dropReps: 5 };
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    const addDrop = () => within(row(1)).getByRole('button', { name: '+ drop' });
    await userEvent.click(addDrop());
    expect(within(row(1)).getByLabelText('Set 2 drop 1 reps')).toHaveProperty('value', '5');
    settings.value = { ...DEFAULT_SETTINGS, dropReps: 0 };
    await userEvent.click(addDrop());
    expect(within(row(1)).getByLabelText('Set 2 drop 2 reps')).toHaveProperty('value', '');
  });

  it('an exercise never logged before takes the default unit from settings', async () => {
    settings.value = { ...DEFAULT_SETTINGS, defaultUnit: 'lb' };
    editor = createEditor(
      await getDb(),
      {
        id: 'w',
        date: '2026-11-27',
        startTime: '18:00',
        endTime: '',
        exercises: [{ id: 'e', name: '', type: 'weights', unit: 'kg', sets: [] }],
      },
      { existing: false },
    );
    render(<Harness editor={editor} />);
    await userEvent.type(screen.getByRole('combobox', { name: 'Exercise name' }), 'Hack squat');
    await waitFor(() => expect(editor.draft.value.exercises[0]).toMatchObject({ unit: 'lb' }), {
      timeout: 1500,
    });
  });
});

describe('type toggle', () => {
  function fresh(): WorkoutDraft {
    return {
      id: 'w',
      date: '2026-11-27',
      startTime: '18:00',
      endTime: '',
      exercises: [{ id: 'e', name: '', type: 'weights', unit: 'kg', sets: [] }],
    };
  }
  const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

  it('is a radio group; picking Cardio switches the exercise and keeps focus on it', async () => {
    editor = createEditor(await getDb(), fresh(), { existing: false });
    render(<Harness editor={editor} />);
    expect(screen.getByRole('radiogroup', { name: 'Exercise type' })).toBeTruthy();
    expect(radio('Weights').checked).toBe(true);
    await userEvent.click(radio('Cardio'));
    await waitFor(() =>
      expect(editor.draft.value.exercises[0]).toMatchObject({ type: 'cardio', typeChosen: true }),
    );
    expect(radio('Cardio').checked).toBe(true);
    // The cardio card replaced the weights card; focus moved to its toggle.
    await waitFor(() => expect(document.activeElement).toBe(radio('Cardio')));
  });

  it('tapping the type already selected still counts as choosing it', async () => {
    editor = createEditor(await getDb(), fresh(), { existing: false });
    render(<Harness editor={editor} />);
    await userEvent.click(radio('Weights'));
    await waitFor(() =>
      expect(editor.draft.value.exercises[0]).toMatchObject({ type: 'weights', typeChosen: true }),
    );
  });
});

describe('Done', () => {
  const card = () => screen.getByRole('region', { name: 'Chest press' });
  const lines = () => [...card().querySelectorAll('.summary-part')].map((l) => l.textContent);

  it('is hidden while a set is open; it closes the exercise to a summary; Edit reopens it', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    expect(within(card()).queryByRole('button', { name: 'Done' })).toBeNull();
    // Set 2 has no reps, so ending it removes it.
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 2' }));
    await userEvent.click(within(card()).getByRole('button', { name: 'Done' }));

    const head = within(card()).getByRole('button', { name: /^Chest press/ });
    expect(head.textContent).toBe('Chest press1 setEdit');
    expect(head.getAttribute('aria-expanded')).toBe('false');
    expect(lines()).toEqual(['8 at 110 kg', '4 at 97.5 kg']);
    expect(within(card()).queryByRole('button', { name: /Start set/ })).toBeNull();
    expect(card().querySelector('input')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(head));

    await userEvent.click(head);
    // Open again, with set 1 still finished: a compact line until edited or a set starts.
    expect(within(card()).getByRole('button', { name: 'Start set 2' })).toBeTruthy();
    expect(row(0).querySelector('.stepper')).toBeNull();
    expect(within(card()).getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('a saved workout opens with its exercises closed; one not started is a single line', async () => {
    const draft = toDraft({
      id: 'w',
      date: '2026-11-27',
      startTime: '18:00',
      exercises: [
        {
          id: 'e',
          name: 'Chest press',
          type: 'weights',
          unit: 'kg',
          sets: [{ startedAt: 1, endedAt: 2, segments: [{ reps: 8, weight: 110 }] }],
        },
        { id: 'c', name: 'Bike', type: 'cardio', metric: 'level', intervals: [] },
      ],
    });
    editor = createEditor(await getDb(), draft, { existing: true });
    render(<Harness editor={editor} />);
    expect(within(card()).getByRole('button', { name: /^Chest press/ }).textContent).toBe(
      'Chest press1 setEdit',
    );
    // Nothing logged yet: one line, which opens when pressed.
    const bike = () => screen.getByRole('region', { name: 'Bike' });
    expect(bike().textContent).toBe('BikeOpen');
    await userEvent.click(within(bike()).getByRole('button', { name: /^Bike/ }));
    // Opened with its set's first row, even though it had none saved.
    expect(within(bike()).getByLabelText('Duration')).toBeTruthy();
  });
});

describe('End set', () => {
  const card = () => screen.getByRole('region', { name: 'Chest press' });

  it('is the main button while a set is open; it ends the set and Start set comes next', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    expect(within(card()).queryByRole('button', { name: /^Start set/ })).toBeNull();
    await userEvent.type(within(row(1)).getByLabelText('Set 2 reps'), '6');
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 2' }));
    expect(row(1).querySelector('.stepper')).toBeNull();
    expect(row(1).querySelector('.summary-text')?.textContent).toBe('6 at 97.5 kg');
    // Set 2 started 1s after set 1 ended.
    expect(row(1).querySelector('.set-rest')?.textContent).toBe('0:01 rest');
    expect(row(0).querySelector('.set-rest')).toBeNull();

    // The next set starts as a repeat of this one; ending it untouched keeps it.
    await userEvent.click(within(card()).getByRole('button', { name: 'Start set 3' }));
    await waitFor(() =>
      expect(within(row(2)).getByLabelText('Set 3 reps')).toHaveProperty('value', '6'),
    );
    expect(within(row(2)).getByLabelText('Set 3 weight in kg')).toHaveProperty('value', '97.5');
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 3' }));
    expect(row(2).querySelector('.summary-text')?.textContent).toBe('6 at 97.5 kg');
    expect(sets()[2]?.endedAt).toBeTypeOf('number');
  });

  it('removes a set with nothing entered', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 2' }));
    expect(rows()).toHaveLength(1);
    expect(within(card()).getByRole('button', { name: 'Start set 2' })).toBeTruthy();
  });
});

describe('editing a finished set', () => {
  const card = () => screen.getByRole('region', { name: 'Chest press' });
  const editSet1 = () => within(card()).getByRole('button', { name: /^Edit set 1:/ });

  it('tapping its line opens it; Done closes it again', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    expect(editSet1().getAttribute('aria-label')).toBe('Edit set 1: 8 at 110, 4 at 97.5 kg');
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 2' }));
    expect(within(card()).getByRole('button', { name: 'Done' })).toBeTruthy();
    await userEvent.click(editSet1());
    expect(within(row(0)).getByLabelText('Set 1 reps')).toHaveProperty('value', '8');
    // Only the set's own Done while it's being corrected.
    expect(within(card()).getAllByRole('button', { name: 'Done' })).toHaveLength(1);
    await userEvent.click(within(row(0)).getByRole('button', { name: 'Done' }));
    expect(
      within(card()).getByRole('button', { name: 'Done' }).classList.contains('card-done'),
    ).toBe(true);
    expect(row(0).querySelector('.stepper')).toBeNull();
  });

  it('holding its line still opens the set menu', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    fireEvent.pointerDown(editSet1(), { button: 2 });
    fireEvent.contextMenu(editSet1());
    expect(await screen.findByRole('menu', { name: 'Set 1 options' })).toBeTruthy();
  });

  it('tapping a set on a closed card opens the exercise with that set ready to edit', async () => {
    editor = createEditor(await getDb(), twoSets(), { existing: false });
    render(<Harness editor={editor} />);
    await userEvent.click(within(card()).getByRole('button', { name: 'End set 2' }));
    await userEvent.click(within(card()).getByRole('button', { name: 'Done' }));
    await userEvent.click(editSet1());
    expect(within(card()).getByRole('button', { name: 'Start set 2' })).toBeTruthy();
    expect(within(row(0)).getByLabelText('Set 1 reps')).toHaveProperty('value', '8');
  });
});
