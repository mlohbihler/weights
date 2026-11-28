// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/instance';
import { saveWorkout } from '../../src/db/workouts';
import type { WorkoutDraft } from '../../src/model/draft';
import type { ExerciseName } from '../../src/model/types';
import { toDraft } from '../../src/model/validate';
import { createEditor, type Editor } from '../../src/state/editor';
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
  return e?.type === 'weights' ? e.sets : [];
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

  it('only the latest set has controls; earlier sets are a summary line', () => {
    expect(row(0).querySelector('.stepper')).toBeNull();
    expect(row(0).querySelector('.summary-text')?.textContent).toBe('8 at 110 ↓ 4 at 97.5 kg');
    expect(within(row(1)).getByRole('button', { name: 'Set 2: 1 rep less' })).toBeTruthy();
    expect(within(row(1)).getByLabelText('Set 2 weight in kg')).toHaveProperty('value', '97.5');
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

  it('stepping reps records the set end; stepping weight does not', async () => {
    await userEvent.click(within(row(1)).getByRole('button', { name: 'Set 2: 5 kg less' }));
    await waitFor(() => expect(sets()[1]?.segments[0]?.weight).toBe('95'));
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
      { key: 'rower', name: 'Rower', type: 'cardio', metric: 'level', lastUsed: 1, useCount: 1 },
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
      { key: 'rower', name: 'Rower', type: 'cardio', metric: 'level', lastUsed: 1, useCount: 1 },
    ];
    render(<Harness editor={editor} names={names} />);
    await waitFor(() => expect(editor.draft.value.exercises[0]?.type).toBe('cardio'), {
      timeout: 1500,
    });
  });
});
