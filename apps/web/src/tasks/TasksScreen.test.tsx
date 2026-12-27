/** @vitest-environment jsdom */
/**
 * tasks.md 4.2 to 4.6: the Tasks screen, against synthetic `Task` data (no
 * prototype fixtures) through a minimal `NotesApi` double. Completion here
 * is this group's local, save-less preview only (group 5 wires the real
 * hook); "today" is always the clock's local date, Dec 20 2026 in these tests.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import type { Task } from '@org-roam-pocket/org';
import type { NotesApi, TasksSnapshot } from '../api/client';
import { createQueryClient } from '../api/queries';
import type { Clock } from '../journal/clock';
import { installDialogPolyfill } from '../test-utils';
import TasksScreen, { taskKey, type RowState } from './TasksScreen';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const unused = () => Promise.reject(new Error('unused'));
const CLOCK: Clock = () => new Date(2026, 11, 20, 9, 0);

let seq = 0;
function mkTask(overrides: Partial<Task> = {}): Task {
  seq += 1;
  return {
    noteId: `note-${seq}`,
    noteTitle: `Note ${seq}`,
    journal: false,
    file: `notes/note-${seq}.org`,
    ordinal: 0,
    line: '* TODO Task',
    keyword: 'TODO',
    priority: null,
    title: `Task ${seq}`,
    tags: [],
    scheduled: null,
    deadline: null,
    closed: null,
    path: [],
    ...overrides,
  };
}

/** `offset` days from the fixed clock's today (Dec 20 2026). */
function dateAt(offset: number): { date: string } {
  const d = new Date(2026, 11, 20 + offset);
  return {
    date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  };
}

function apiWith(tasks: Task[]): NotesApi {
  const snapshot: TasksSnapshot = { rev: 'r1', builtAt: '2026-12-20T00:00:00.000Z', tasks };
  return {
    getIndex: unused,
    getNote: unused,
    search: unused,
    saveNote: unused,
    createNote: unused,
    getTasks: () => Promise.resolve(snapshot),
  };
}

function renderScreen(tasks: Task[], extra: Partial<Parameters<typeof TasksScreen>[0]> = {}) {
  const client = createQueryClient();
  const onOpenTask = vi.fn<(noteId: string, ordinal: number) => void>();
  const api = extra.api ?? apiWith(tasks);
  const utils = render(
    <QueryClientProvider client={client}>
      <TasksScreen api={api} clock={CLOCK} onOpenTask={onOpenTask} {...extra} />
    </QueryClientProvider>,
  );
  return { ...utils, onOpenTask };
}

/**
 * Only this group (4) renders `TasksScreen` bare, so there is no local,
 * save-less completion preview any more (group 5 owns it: `tasks/completion.tsx`).
 * The two tests here that exercise a tap-to-done row stand in a tiny
 * controlled harness that mimics what the real hook does to `rowState`
 * (lingering on completion), without any network call.
 */
function Controlled({ tasks }: { tasks: Task[] }) {
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  return (
    <TasksScreen
      api={apiWith(tasks)}
      clock={CLOCK}
      onOpenTask={() => undefined}
      rowState={rowState}
      onComplete={(t) => setRowState((cur) => ({ ...cur, [taskKey(t)]: { lingering: true } }))}
    />
  );
}
function renderControlled(tasks: Task[]) {
  const client = createQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <Controlled tasks={tasks} />
    </QueryClientProvider>,
  );
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-task]')];
const rowOf = (title: string) => rows().find((r) => r.textContent?.includes(title))!;
const groupIds = () =>
  [...document.querySelectorAll<HTMLElement>('[data-group]')].map((g) => g.dataset.group);
const user = () => userEvent.setup();

async function settled() {
  await waitFor(() => expect(document.querySelector('[role="status"]')).toBeNull());
}

describe('Agenda groups', () => {
  it('lists Overdue, Today and Next 7 days in order, each with its count', async () => {
    const overdue = mkTask({ title: 'Overdue task', scheduled: dateAt(-2) });
    const todayTask = mkTask({ title: 'Today task', scheduled: dateAt(0) });
    const soon = mkTask({ title: 'Soon task', scheduled: dateAt(3) });
    renderScreen([overdue, todayTask, soon]);
    await settled();
    expect(groupIds()).toEqual(['overdue', 'today', 'next7']);
    expect(rows().map((r) => r.textContent?.includes('Overdue task'))).toContain(true);
    expect(rows().map((r) => r.textContent?.includes('Today task'))).toContain(true);
    expect(rows().map((r) => r.textContent?.includes('Soon task'))).toContain(true);
    const overdueGroup = document.querySelector('[data-group="overdue"] [data-count]');
    expect(overdueGroup?.textContent).toBe('1');
  });

  it('omits an empty Next 7 days group entirely', async () => {
    const overdue = mkTask({ title: 'Overdue only', scheduled: dateAt(-1) });
    renderScreen([overdue]);
    await settled();
    expect(groupIds()).not.toContain('next7');
  });
});

describe('Backlog collapsed notes and expansion', () => {
  it('groups undated tasks by note, collapsed, and expands to show the heading path', async () => {
    const a1 = mkTask({
      noteId: 'n-a',
      noteTitle: 'Alpha garden',
      title: 'Plant bulbs',
      path: ['Beds', 'North bed'],
    });
    const a2 = mkTask({ noteId: 'n-a', noteTitle: 'Alpha garden', title: 'Water seedlings' });
    const b1 = mkTask({ noteId: 'n-b', noteTitle: 'Beta garden', title: 'Order mulch' });
    const { user: u } = { user: user() };
    renderScreen([a1, a2, b1]);
    await settled();
    await u.click(screen.getByRole('radio', { name: 'Backlog' }));
    const noteButton = screen.getByRole('button', { name: /Alpha garden/u });
    expect(noteButton.getAttribute('aria-expanded')).toBe('false');
    expect(within(noteButton).getByText('2')).toBeTruthy();
    expect(screen.queryByText('Plant bulbs')).toBeNull();
    await u.click(noteButton);
    expect(noteButton.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Plant bulbs')).toBeTruthy();
    expect(screen.getByText('Beds › North bed')).toBeTruthy();
  });
});

describe('row anatomy', () => {
  it('line 1 is checkbox, keyword, title; line 2 is priority, note, date', async () => {
    const t = mkTask({
      title: 'Order seed potatoes',
      keyword: 'TODO',
      priority: 'A',
      scheduled: dateAt(3),
      noteTitle: 'Garden plans',
    });
    renderScreen([t]);
    await settled();
    const row = rowOf('Order seed potatoes');
    expect(
      within(row).getByRole('button', { name: 'Mark done: Order seed potatoes' }),
    ).toBeTruthy();
    expect(within(row).getByText('TODO')).toBeTruthy();
    expect(within(row).getByText('Order seed potatoes')).toBeTruthy();
    const meta = row.querySelector('[data-row-meta]')!;
    expect(meta.textContent).toContain('[#A]');
    expect(meta.textContent).toContain('Garden plans');
    expect(meta.textContent).toContain('Sched');
  });
});

describe('tags are not on rows', () => {
  it('a tagged task shows no tag text in its row', async () => {
    const t = mkTask({ title: 'Weed the beds', tags: ['garden', 'errand'], scheduled: dateAt(2) });
    renderScreen([t]);
    await settled();
    const row = rowOf('Weed the beds');
    expect(row.textContent).not.toContain('garden');
    expect(row.textContent).not.toContain('errand');
  });
});

describe('tap row opens ?h=<ordinal>', () => {
  it('opens the note at the task heading', async () => {
    const t = mkTask({ noteId: 'note-x', ordinal: 4, title: 'Prune roses', scheduled: dateAt(1) });
    const { onOpenTask } = renderScreen([t]);
    await settled();
    const row = rowOf('Prune roses');
    await user().click(row.querySelector('[data-row-open]')!);
    expect(onOpenTask).toHaveBeenCalledWith('note-x', 4);
  });
});

describe('only the checkbox completes', () => {
  it('the row link never completes; only the checkbox does', async () => {
    const t = mkTask({ title: 'Mulch the beds', scheduled: dateAt(1) });
    renderControlled([t]);
    await settled();
    const row = rowOf('Mulch the beds');
    await user().click(row.querySelector('[data-row-open]')!);
    expect(row.querySelector('[data-checkbox]')?.getAttribute('data-checkbox')).toBe('open');
    await user().click(within(row).getByRole('button', { name: 'Mark done: Mulch the beds' }));
    expect(row.querySelector('[data-checkbox]')?.getAttribute('data-checkbox')).toBe('done');
  });
});

describe('cap at 5, six shows all', () => {
  it('seven rows cap at 5 with "Show 2 more"; six rows show all', async () => {
    const seven = Array.from({ length: 7 }, (_, i) =>
      mkTask({ title: `Seven ${i}`, scheduled: dateAt(i + 1) }),
    );
    renderScreen(seven);
    await settled();
    expect(document.querySelectorAll('[data-group="next7"] [data-task]')).toHaveLength(5);
    const more = screen.getByRole('button', { name: 'Show 2 more' });
    await user().click(more);
    expect(document.querySelectorAll('[data-group="next7"] [data-task]')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Show fewer' })).toBeTruthy();
    cleanup();

    const six = Array.from({ length: 6 }, (_, i) =>
      mkTask({ title: `Six ${i}`, scheduled: dateAt(i + 1) }),
    );
    renderScreen(six);
    await settled();
    expect(document.querySelectorAll('[data-group="next7"] [data-task]')).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /^Show \d+ more$/u })).toBeNull();
  });
});

describe('state resets on leaving', () => {
  it('view, filters and expansion do not survive an unmount and remount', async () => {
    const t = mkTask({ noteId: 'n-x', title: 'Undated task', tags: ['garden'] });
    const api = apiWith([t]);
    const { unmount } = renderScreen([], { api });
    await settled();
    await user().click(screen.getByRole('radio', { name: 'Backlog' }));
    await user().click(screen.getByRole('button', { name: 'Tags' }));
    await user().click(screen.getByRole('button', { name: /garden/u }));
    expect((screen.getByRole('radio', { name: 'Backlog' }) as HTMLInputElement).checked).toBe(true);
    unmount();
    renderScreen([], { api });
    await settled();
    expect((screen.getByRole('radio', { name: 'Agenda' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole('button', { name: /garden ×/u })).toBeNull();
  });
});

describe('done chip counts closed tasks', () => {
  it('the Done chip counts every closed task, not just the current view', async () => {
    const open1 = mkTask({ keyword: 'TODO', title: 'Open one', scheduled: dateAt(1) });
    const done1 = mkTask({ keyword: 'DONE', title: 'Done one', closed: { date: '2026-12-15' } });
    const done2 = mkTask({ keyword: 'KILL', title: 'Killed one', closed: { date: '2026-12-16' } });
    renderScreen([open1, done1, done2]);
    await settled();
    expect(screen.getByRole('button', { name: 'Done2' })).toBeTruthy();
  });
});

describe('agenda length does not grow with the backlog', () => {
  it('a large Backlog leaves the Agenda row count unchanged', async () => {
    const agendaTasks = [mkTask({ title: 'Agenda one', scheduled: dateAt(0) })];
    const backlogTasks = Array.from({ length: 40 }, (_, i) => mkTask({ title: `Backlog ${i}` }));
    renderScreen([...agendaTasks, ...backlogTasks]);
    await settled();
    expect(rows()).toHaveLength(1);
  });
});

describe('opens on Agenda with the eyebrow and no sentence', () => {
  it('shows the Tasks eyebrow and the Agenda segment selected, with no intro sentence', async () => {
    const t = mkTask({ title: 'Something', scheduled: dateAt(1) });
    renderScreen([t]);
    await settled();
    expect(screen.getByRole('heading', { name: 'Tasks' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Agenda' }) as HTMLInputElement).checked).toBe(true);
    expect(document.querySelector('[data-tasks] > p')).toBeNull();
  });
});

describe('switching view changes groups and chip counts', () => {
  it('Backlog shows its own groups and keyword counts', async () => {
    const agendaTodo = mkTask({ keyword: 'TODO', title: 'Agenda todo', scheduled: dateAt(1) });
    const backlogWait = mkTask({ keyword: 'WAIT', title: 'Backlog wait' });
    renderScreen([agendaTodo, backlogWait]);
    await settled();
    expect(groupIds()).toEqual(['today', 'next7']);
    expect(screen.getByRole('button', { name: 'TODO1' })).toBeTruthy();
    await user().click(screen.getByRole('radio', { name: 'Backlog' }));
    expect(groupIds()).toEqual(['unscheduled']);
    expect(screen.getByRole('button', { name: 'WAIT1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^TODO/u })).toBeNull();
  });
});

describe('zero tasks anywhere has no switch', () => {
  it('a brand-new user sees no segmented control or chips', async () => {
    renderScreen([]);
    await settled();
    expect(screen.getByText('No tasks yet')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Task filters' })).toBeNull();
  });
});

describe('date classes', () => {
  it('overdue is coloured, today is heavier, later is plain', async () => {
    const overdue = mkTask({ title: 'Overdue row', scheduled: dateAt(-3) });
    const todayRow = mkTask({ title: 'Today row', scheduled: dateAt(0) });
    const later = mkTask({ title: 'Soon row', scheduled: dateAt(4) });
    renderScreen([overdue, todayRow, later]);
    await settled();
    const overdueWhen = rowOf('Overdue row').querySelector('[data-when]')!;
    expect(overdueWhen.className).toContain('text-status-conflict');
    expect(overdueWhen.className).toContain('whitespace-nowrap');
    const todayWhen = rowOf('Today row').querySelector('[data-when]')!;
    expect(todayWhen.className).not.toContain('text-status-conflict');
    expect(todayWhen.className).toContain('font-semibold');
    const laterWhen = rowOf('Soon row').querySelector('[data-when]')!;
    expect(laterWhen.className).not.toContain('text-status-conflict');
    expect(laterWhen.className).not.toContain('font-semibold');
  });
});

describe('lingering row drops relative wording', () => {
  it('a completed row keeps the date, drops the relative wording and strikes through', async () => {
    const t = mkTask({ title: 'Finish the trellis', deadline: dateAt(4) });
    renderControlled([t]);
    await settled();
    const row = rowOf('Finish the trellis');
    const beforeWhen = row.querySelector('[data-when]')!;
    expect(beforeWhen.textContent).toContain('·');
    await user().click(within(row).getByRole('button', { name: 'Mark done: Finish the trellis' }));
    const afterWhen = row.querySelector('[data-when]')!;
    expect(afterWhen.textContent).not.toContain('·');
    expect(afterWhen.className).not.toContain('text-status-conflict');
    expect(row.querySelector('[data-row-title]')?.className).toContain('line-through');
    expect(within(row).getByText('DONE')).toBeTruthy();
  });
});

describe('keyword chip counts follow the view', () => {
  it('a keyword present only in Backlog has no chip in Agenda, and vice versa', async () => {
    const agendaTodo = mkTask({ keyword: 'TODO', title: 'Agenda todo', scheduled: dateAt(1) });
    const backlogHold = mkTask({ keyword: 'HOLD', title: 'Backlog hold' });
    renderScreen([agendaTodo, backlogHold]);
    await settled();
    expect(screen.queryByRole('button', { name: /^HOLD/u })).toBeNull();
    await user().click(screen.getByRole('radio', { name: 'Backlog' }));
    expect(screen.getByRole('button', { name: 'HOLD1' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^TODO/u })).toBeNull();
  });
});

describe('inherited tags', () => {
  it('a tag the task inherited (already merged into task.tags) appears in the sheet', async () => {
    const t = mkTask({ title: 'Inherited tag task', tags: ['garden'], scheduled: dateAt(1) });
    renderScreen([t]);
    await settled();
    await user().click(screen.getByRole('button', { name: 'Tags' }));
    const sheetItem = screen.getByRole('button', { name: /garden/u });
    expect(within(sheetItem).getByText('1')).toBeTruthy();
  });
});

describe('two tags AND', () => {
  it('selecting two tags keeps only tasks that carry both', async () => {
    const both = mkTask({
      title: 'Has both tags',
      tags: ['garden', 'errand'],
      scheduled: dateAt(1),
    });
    const onlyOne = mkTask({ title: 'Has one tag', tags: ['garden'], scheduled: dateAt(2) });
    renderScreen([both, onlyOne]);
    await settled();
    await user().click(screen.getByRole('button', { name: 'Tags' }));
    await user().click(screen.getByRole('button', { name: /garden/u }));
    await user().click(screen.getByRole('button', { name: /errand/u }));
    expect(screen.getByText('Has both tags')).toBeTruthy();
    expect(screen.queryByText('Has one tag')).toBeNull();
  });
});

describe('no match', () => {
  it('a filter combination with no tasks shows the no-match state with Clear filters', async () => {
    const todo = mkTask({
      title: 'Garden TODO',
      keyword: 'TODO',
      tags: ['garden'],
      scheduled: dateAt(1),
    });
    const wait = mkTask({
      title: 'Errand WAIT',
      keyword: 'WAIT',
      tags: ['errand'],
      scheduled: dateAt(2),
    });
    renderScreen([todo, wait]);
    await settled();
    await user().click(screen.getByRole('button', { name: 'Tags' }));
    await user().click(screen.getByRole('button', { name: /garden/u }));
    await user().click(screen.getByRole('button', { name: 'WAIT1' }));
    expect(screen.getByText('No tasks match these filters')).toBeTruthy();
    await user().click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByText('Garden TODO')).toBeTruthy();
    expect(screen.getByText('Errand WAIT')).toBeTruthy();
  });
});

describe('done list order and cap', () => {
  it('flat, newest first by CLOSED, capped at 50, with the full count in the chip', async () => {
    const tasks = Array.from({ length: 51 }, (_, i) =>
      mkTask({
        keyword: 'DONE',
        title: `Closed ${i}`,
        closed: {
          date: '2026-12-01',
          time: String(i).padStart(2, '0').slice(0, 2).padStart(2, '0') + ':00',
        },
      }),
    );
    // Make the ordering unambiguous: later index = later time, except keep within 0-23.
    const ordered = tasks.map((t, i) =>
      i < 24
        ? t
        : { ...t, closed: { date: '2026-12-02', time: `${String(i - 24).padStart(2, '0')}:00` } },
    );
    renderScreen(ordered);
    await settled();
    await user().click(screen.getByRole('button', { name: 'Done51' }));
    const doneRows = document.querySelectorAll('[data-group="done"] [data-task]');
    expect(doneRows).toHaveLength(50);
    // Newest (2026-12-02, latest time) first.
    expect(doneRows[0]?.textContent).toContain('Closed 50');
  });
});

describe('done list rows render checked (t_a29ffa2a)', () => {
  it('a DONE and a KILL row in the Done list show a checked box, aria-pressed, struck title', async () => {
    const done = mkTask({
      keyword: 'DONE',
      title: 'Finished thing',
      closed: { date: '2026-12-15' },
    });
    const killed = mkTask({
      keyword: 'KILL',
      title: 'Dropped thing',
      closed: { date: '2026-12-14' },
    });
    const open = mkTask({ keyword: 'TODO', title: 'Still open', scheduled: dateAt(1) });
    renderScreen([done, killed, open]);
    await settled();
    await user().click(screen.getByRole('button', { name: 'Done2' }));
    const doneRows = document.querySelectorAll<HTMLElement>('[data-group="done"] [data-task]');
    expect(doneRows).toHaveLength(2);
    for (const row of doneRows) {
      expect(row.querySelector('[data-checkbox]')?.getAttribute('data-checkbox')).toBe('done');
      expect(row.querySelector('[data-checkbox-button]')?.getAttribute('aria-pressed')).toBe(
        'true',
      );
      expect(row.querySelector('[data-row-title]')?.className).toContain('line-through');
    }
    // A closed row is named for what it is, not as an available action.
    expect(screen.getByRole('button', { name: 'Done: Finished thing' })).toBeTruthy();
    // Keywords stay what the note says.
    expect(doneRows[1]?.textContent).toContain('KILL');
  });

  it('pressing a checked Done row does not call onComplete', async () => {
    const done = mkTask({
      keyword: 'DONE',
      title: 'Finished thing',
      closed: { date: '2026-12-15' },
    });
    const onComplete = vi.fn();
    renderScreen([done], { onComplete });
    await settled();
    await user().click(screen.getByRole('button', { name: 'Done1' }));
    await user().click(document.querySelector('[data-group="done"] [data-checkbox-button]')!);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('open rows in Agenda stay unchecked', async () => {
    renderScreen([mkTask({ title: 'Open one', scheduled: dateAt(0) })]);
    await settled();
    expect(document.querySelector('[data-checkbox]')?.getAttribute('data-checkbox')).toBe('open');
  });
});

describe('empty states', () => {
  it('brand-new, nothing due, and an empty Backlog', async () => {
    renderScreen([]);
    await settled();
    expect(screen.getByText('No tasks yet')).toBeTruthy();
    expect(screen.getByText('* TODO Order seed potatoes')).toBeTruthy();
    cleanup();

    const laterOnly = mkTask({ title: 'Later task', scheduled: dateAt(40) });
    renderScreen([laterOnly]);
    await settled();
    expect(screen.getByText('Nothing due')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Task filters' })).toBeNull();
    await user().click(screen.getByRole('button', { name: 'Open Backlog' }));
    expect(screen.getByText('Later task')).toBeTruthy();
    cleanup();

    const agendaOnly = mkTask({ title: 'Due now', scheduled: dateAt(0) });
    renderScreen([agendaOnly]);
    await settled();
    await user().click(screen.getByRole('radio', { name: 'Backlog' }));
    expect(screen.getByText('Backlog is empty')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Task filters' })).toBeNull();
  });
});

describe('first task appears', () => {
  it('the switch and chips show up once a task exists', async () => {
    let tasks: Task[] = [];
    const api: NotesApi = {
      getIndex: unused,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
      getTasks: () => Promise.resolve({ rev: 'r1', builtAt: '2026-12-20T00:00:00.000Z', tasks }),
    };
    const { unmount } = renderScreen([], { api });
    await settled();
    expect(screen.queryByRole('radio')).toBeNull();
    unmount();
    tasks = [mkTask({ title: 'Arrived task', scheduled: dateAt(1) })];
    renderScreen([], { api });
    await screen.findByRole('radio', { name: 'Agenda' });
    expect(screen.getByText('Arrived task')).toBeTruthy();
  });
});

/** A row refetches away (B6): built on a mutable task list and an invalidation the test drives. */
function renderRefetchable(initial: Task[]) {
  let tasks = initial;
  const client = createQueryClient();
  const api: NotesApi = {
    getIndex: unused,
    getNote: unused,
    search: unused,
    saveNote: unused,
    createNote: unused,
    getTasks: () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks }),
  };
  render(
    <QueryClientProvider client={client}>
      <TasksScreen api={api} clock={CLOCK} onOpenTask={() => undefined} />
    </QueryClientProvider>,
  );
  return {
    setTasks: (next: Task[]) => {
      tasks = next;
    },
    reload: () => client.invalidateQueries({ queryKey: ['tasks'] }),
  };
}

describe('focus follows a row that leaves', () => {
  it('moves focus to the next row checkbox when a row ahead of it leaves', async () => {
    const [a, b, c] = [
      mkTask({ title: 'Row A', scheduled: dateAt(1) }),
      mkTask({ title: 'Row B', scheduled: dateAt(1) }),
      mkTask({ title: 'Row C', scheduled: dateAt(1) }),
    ];
    const h = renderRefetchable([a, b, c]);
    await settled();
    const checkboxB = screen.getByRole('button', { name: 'Mark done: Row B' });
    checkboxB.focus();
    expect(document.activeElement).toBe(checkboxB);
    h.setTasks([a, c]);
    await act(() => h.reload());
    await waitFor(() => expect(screen.queryByText('Row B')).toBeNull());
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Mark done: Row C');
  });

  it('moves focus to the previous row checkbox when the last row leaves', async () => {
    const [a, b] = [
      mkTask({ title: 'Row A', scheduled: dateAt(1) }),
      mkTask({ title: 'Row B', scheduled: dateAt(1) }),
    ];
    const h = renderRefetchable([a, b]);
    await settled();
    const checkboxB = screen.getByRole('button', { name: 'Mark done: Row B' });
    checkboxB.focus();
    h.setTasks([a]);
    await act(() => h.reload());
    await waitFor(() => expect(screen.queryByText('Row B')).toBeNull());
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Mark done: Row A');
  });

  it('moves focus to the screen heading when no sibling row is left', async () => {
    const a = mkTask({ title: 'Row A', scheduled: dateAt(1) });
    const h = renderRefetchable([a]);
    await settled();
    const checkboxA = screen.getByRole('button', { name: 'Mark done: Row A' });
    checkboxA.focus();
    h.setTasks([]);
    await act(() => h.reload());
    await waitFor(() => expect(screen.queryByText('Row A')).toBeNull());
    expect(document.activeElement?.textContent).toBe('Tasks');
  });

  it('falls back to an external ref when hideHeader has no heading of its own', async () => {
    // Gap left by the earlier TasksFrame pass: with hideHeader, this screen
    // renders no <h1> of its own, so B6's last resort must use the owner's
    // header instead of dropping focus to body.
    const a = mkTask({ title: 'Row A', scheduled: dateAt(1) });
    let tasks: Task[] = [a];
    const client = createQueryClient();
    const api: NotesApi = {
      getIndex: unused,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
      getTasks: () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks }),
    };
    function Harness() {
      const fallbackFocusRef = { current: null as HTMLHeadingElement | null };
      return (
        <QueryClientProvider client={client}>
          <h1 ref={(el) => void (fallbackFocusRef.current = el)} tabIndex={-1}>
            Tasks
          </h1>
          <TasksScreen
            api={api}
            clock={CLOCK}
            onOpenTask={() => undefined}
            hideHeader
            fallbackFocusRef={fallbackFocusRef}
          />
        </QueryClientProvider>
      );
    }
    render(<Harness />);
    // `settled()` watches for the screen's own status region, which this
    // screen never renders under `hideHeader` (its owner shows the wait
    // instead), so wait for the row itself.
    await screen.findByRole('button', { name: 'Mark done: Row A' });
    expect(screen.getAllByRole('heading', { name: 'Tasks' }).length).toBe(1); // only the harness's
    const checkboxA = screen.getByRole('button', { name: 'Mark done: Row A' });
    checkboxA.focus();
    tasks = [];
    await act(() => client.invalidateQueries({ queryKey: ['tasks'] }));
    await waitFor(() => expect(screen.queryByText('Row A')).toBeNull());
    expect(document.activeElement?.tagName).toBe('H1');
    expect(document.activeElement?.textContent).toBe('Tasks');
    expect(document.activeElement).not.toBe(document.body);
  });

  it('never steals focus when it was not in the leaving row', async () => {
    const [a, b] = [
      mkTask({ title: 'Row A', scheduled: dateAt(1) }),
      mkTask({ title: 'Row B', scheduled: dateAt(1) }),
    ];
    const h = renderRefetchable([a, b]);
    await settled();
    const elsewhere = screen.getByRole('radio', { name: 'Agenda' });
    elsewhere.focus();
    h.setTasks([a]);
    await act(() => h.reload());
    await waitFor(() => expect(screen.queryByText('Row B')).toBeNull());
    expect(document.activeElement).toBe(elsewhere);
  });
});
