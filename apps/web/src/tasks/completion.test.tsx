/** @vitest-environment jsdom */
/**
 * tasks.md groups 5 and 6: completing a task for real (`useCompleteTask`,
 * `TasksWithCompletion`). Hook-level tests drive `useCompleteTask` directly
 * against a minimal `NotesApi` double (no draft, no editor, every write
 * through `saveNote`); a few UI-level tests render `TasksWithCompletion` for
 * behaviour that only exists on the row (the disabled states, the counts).
 * "today" is the clock's local date, Dec 20 2026, as in `TasksScreen.test.tsx`.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { Task } from '@org-roam-pocket/org';
import type { NoteResponse, NotesApi, SaveResult, TasksSnapshot } from '../api/client';
import { createQueryClient } from '../api/queries';
import { anyWriteOut } from '../editor/pending-saves';
import type { Clock } from '../journal/clock';
import { installDialogPolyfill } from '../test-utils';
import { newEntryId, type QueueEntry } from '../offline/queue';
import { taskKey } from './TasksScreen';
import {
  OFFLINE_REASON,
  READ_ONLY_REASON,
  REFRESH_REASON,
  TASK_STILL_SAVING,
  TasksWithCompletion,
  UNDO_REFUSED,
  useCompleteTask,
  type UseCompleteTaskOptions,
} from './completion';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.useRealTimers();
});

const unused = () => Promise.reject(new Error('unused'));
const CLOCK: Clock = () => new Date(2026, 11, 20, 9, 0);
const NOTE_TEXT = '* TODO Order seed potatoes\nSCHEDULED: <2026-12-20 Sun>\n';

let seq = 0;
function mkTask(overrides: Partial<Task> = {}): Task {
  seq += 1;
  return {
    noteId: `note-${seq}`,
    noteTitle: `Note ${seq}`,
    journal: false,
    file: `notes/note-${seq}.org`,
    ordinal: 0,
    line: '* TODO Order seed potatoes',
    keyword: 'TODO',
    priority: null,
    title: 'Order seed potatoes',
    tags: [],
    scheduled: { date: '2026-12-20' },
    deadline: null,
    closed: null,
    path: [],
    ...overrides,
  };
}

function noteOf(task: Task, text: string, rev = 'r1'): NoteResponse {
  return {
    id: task.noteId,
    title: task.noteTitle,
    aliases: [],
    file: task.file,
    level: 0,
    olp: null,
    tags: [],
    type: 'note',
    rev,
    text,
    backlinks: [],
  };
}

function mkApi(getNote: NotesApi['getNote'], saveNote: NotesApi['saveNote']): NotesApi {
  return { getIndex: unused, getNote, search: unused, saveNote, createNote: unused };
}

/** One microtask tick: lets an already-resolved promise's `.then` run. */
const tick = () => act(async () => Promise.resolve());
async function flush(n = 16) {
  for (let i = 0; i < n; i++) await tick();
}

function setup(api: NotesApi, overrides: Partial<UseCompleteTaskOptions> = {}) {
  const client = createQueryClient();
  const showToast = vi.fn();
  const openConflict = vi.fn();
  const onStatus = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const rh = renderHook(
    () =>
      useCompleteTask({
        api,
        clock: CLOCK,
        online: true,
        readOnly: false,
        ...overrides,
        showToast,
        openConflict,
        onStatus,
      }),
    { wrapper },
  );
  return { ...rh, showToast, openConflict, onStatus };
}

describe('one save, only the heading changes', () => {
  it('reads the note at its current revision and splices the completion', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT, 'r1'));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).toHaveBeenCalledWith(task.noteId);
    expect(saveNote).toHaveBeenCalledTimes(1);
    const [id, body] = saveNote.mock.calls[0] as [string, { text: string; baseRev: string }];
    expect(id).toBe(task.noteId);
    expect(body.baseRev).toBe('r1');
    expect(body.text).toBe(
      '* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 09:00] SCHEDULED: <2026-12-20 Sun>\n',
    );
  });
});

describe('refuses when the heading moved', () => {
  it('writes nothing, shows the reason in the row, and the row clears on refetch', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, '* TODO Something else\n'));
    const saveNote = vi.fn();
    const client = createQueryClient();
    let resolveInvalidate: () => void = () => undefined;
    vi.spyOn(client, 'invalidateQueries').mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveInvalidate = resolve;
        }),
    );
    const showToast = vi.fn();
    const openConflict = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const h = renderHook(
      () =>
        useCompleteTask({
          api: mkApi(getNote, saveNote),
          clock: CLOCK,
          online: true,
          readOnly: false,
          showToast,
          openConflict,
        }),
      { wrapper },
    );
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
    expect(h.result.current.rowState[taskKey(task)]?.movedReason).toBe(REFRESH_REASON);
    act(() => resolveInvalidate());
    await flush();
    expect(h.result.current.rowState[taskKey(task)]).toBeUndefined();
  });
});

describe('no draft is written', () => {
  it('writes nothing to this device\u2019s storage', async () => {
    localStorage.clear();
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
  });
});

describe('IDEA and HOLD complete to DONE', () => {
  it.each(['IDEA', 'HOLD'] as const)('%s becomes DONE', async (kw) => {
    const task = mkTask({ keyword: kw, line: `* ${kw} Order seed potatoes` });
    const text = `* ${kw} Order seed potatoes\nSCHEDULED: <2026-12-20 Sun>\n`;
    const getNote = vi.fn().mockResolvedValue(noteOf(task, text));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    const body = saveNote.mock.calls[0]?.[1] as { text: string };
    expect(body.text).toContain('* DONE Order seed potatoes');
  });
});

describe('lingers 4 seconds then leaves', () => {
  it('the row lingers for 4 s then the per-task state clears', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const task = mkTask();
    const key = taskKey(task);
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(h.result.current.rowState[key]?.lingering).toBe(true);
    await act(() => vi.advanceTimersByTime(3999));
    expect(h.result.current.rowState[key]?.lingering).toBe(true);
    await act(() => vi.advanceTimersByTime(1));
    expect(h.result.current.rowState[key]).toBeUndefined();
  });
});

describe('linger timer on unmount', () => {
  it('clears the pending linger timer when the screen unmounts', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const clearSpy = vi.spyOn(window, 'clearTimeout');
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(h.result.current.rowState[taskKey(task)]?.lingering).toBe(true);
    const before = clearSpy.mock.calls.length;
    h.unmount();
    expect(clearSpy.mock.calls.length).toBeGreaterThan(before);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('counts drop at once', () => {
  it('the group header count drops as soon as the checkbox is tapped', async () => {
    const task = mkTask({ title: 'Order seed potatoes' });
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const snapshot: TasksSnapshot = { rev: 'r1', builtAt: 't', tasks: [task] };
    const api: NotesApi = mkApi(getNote, saveNote);
    api.getTasks = () => Promise.resolve(snapshot);
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly={false}
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(document.querySelector('[data-group="today"]')).toBeTruthy());
    expect(document.querySelector('[data-group="today"] [data-count]')?.textContent).toBe('1');
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Mark done: Order seed potatoes' }));
    await waitFor(() =>
      expect(document.querySelector('[data-group="today"] [data-count]')?.textContent).toBe('0'),
    );
  });
});

describe('toast names the task', () => {
  it('shows "Marked DONE: <title>" with Undo', async () => {
    const task = mkTask({ title: 'Order seed potatoes' });
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(h.showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Marked DONE: Order seed potatoes',
        action: expect.objectContaining({ label: 'Undo' }),
      }),
    );
  });
});

describe('announced once', () => {
  it('the toast fires exactly once for one completion', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    await act(() => vi.advanceTimersByTime(4000));
    expect(h.showToast).toHaveBeenCalledTimes(1);
  });
});

describe('undo restores the task', () => {
  it('writes the inverse edit as a new save', async () => {
    const task = mkTask();
    const doneText =
      '* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 09:00] SCHEDULED: <2026-12-20 Sun>\n';
    const getNote = vi
      .fn()
      .mockResolvedValueOnce(noteOf(task, NOTE_TEXT, 'r1'))
      .mockResolvedValueOnce(noteOf(task, doneText, 'r2'));
    const saveNote = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult)
      .mockResolvedValueOnce({ kind: 'saved', rev: 'r3', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    const undo = h.showToast.mock.calls[0]?.[0].action.onAction as () => void;
    act(() => undo());
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(2);
    const body = saveNote.mock.calls[1]?.[1] as { text: string; baseRev: string };
    expect(body.text).toBe(NOTE_TEXT);
    expect(body.baseRev).toBe('r2');
    expect(h.result.current.rowState[taskKey(task)]).toBeUndefined();
  });
});

describe('undo refused when the section changed', () => {
  it('writes nothing and says the task changed', async () => {
    const task = mkTask();
    const changedElsewhere = '* WAIT Order seed potatoes (changed in Emacs)\n';
    const getNote = vi
      .fn()
      .mockResolvedValueOnce(noteOf(task, NOTE_TEXT, 'r1'))
      .mockResolvedValueOnce(noteOf(task, changedElsewhere, 'r2'));
    const saveNote = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    const undo = h.showToast.mock.calls[0]?.[0].action.onAction as () => void;
    act(() => undo());
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(h.showToast).toHaveBeenCalledWith(expect.objectContaining({ message: UNDO_REFUSED }));
  });
});

describe('no response, completion had landed', () => {
  it('re-reads the note and shows the task completed', async () => {
    const task = mkTask();
    const doneText =
      '* DONE Order seed potatoes\nCLOSED: [2026-12-20 Sun 09:00] SCHEDULED: <2026-12-20 Sun>\n';
    const getNote = vi
      .fn()
      .mockResolvedValueOnce(noteOf(task, NOTE_TEXT, 'r1'))
      .mockResolvedValueOnce(noteOf(task, doneText, 'r2'));
    const saveNote = vi.fn().mockResolvedValue({ kind: 'offline' } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).toHaveBeenCalledTimes(2);
    expect(h.result.current.rowState[taskKey(task)]?.lingering).toBe(true);
  });
});

describe('no response, it had not', () => {
  it('re-reads the note and offers the checkbox again', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT, 'r1'));
    const saveNote = vi.fn().mockResolvedValue({ kind: 'offline' } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).toHaveBeenCalledTimes(2);
    expect(h.result.current.rowState[taskKey(task)]).toBeUndefined();
  });
});

describe('overlapping change shows the row state', () => {
  it('marks the row Conflict, with Review and Try again', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT, 'r1'));
    const saveNote = vi.fn().mockResolvedValue({
      kind: 'conflict',
      conflictId: 'c-1',
      path: task.file,
    } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    const row = h.result.current.rowState[taskKey(task)];
    expect(row?.conflict).toBe(true);
    expect(typeof row?.onReview).toBe('function');
    expect(typeof row?.onRetry).toBe('function');
    expect(h.onStatus).toHaveBeenCalledWith({ kind: 'conflict' }, null);
  });
});

describe('Review opens the conflict view', () => {
  it('calls openConflict with the server\u2019s conflict id', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT, 'r1'));
    const saveNote = vi.fn().mockResolvedValue({
      kind: 'conflict',
      conflictId: 'c-1',
      path: task.file,
    } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    act(() => h.result.current.rowState[taskKey(task)]?.onReview?.());
    expect(h.openConflict).toHaveBeenCalledWith('c-1');
  });
});

describe('Try again after resolve completes', () => {
  it('reads the note afresh and repeats the completion', async () => {
    const task = mkTask();
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT, 'r1'));
    const saveNote = vi
      .fn()
      .mockResolvedValueOnce({
        kind: 'conflict',
        conflictId: 'c-1',
        path: task.file,
      } satisfies SaveResult)
      .mockResolvedValueOnce({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(h.result.current.rowState[taskKey(task)]?.conflict).toBe(true);
    act(() => h.result.current.rowState[taskKey(task)]?.onRetry?.());
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(2);
    expect(h.result.current.rowState[taskKey(task)]?.lingering).toBe(true);
  });
});

describe('repeating task is disabled with a reason', () => {
  it('shows a dashed checkbox and the repeater, and writes nothing on tap', async () => {
    const task = mkTask({
      title: 'Water the beds',
      line: '* TODO Water the beds',
      scheduled: { date: '2026-12-20', repeater: '+1w' },
    });
    const api = mkApi(unused, vi.fn());
    api.getTasks = () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks: [task] });
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly={false}
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Water the beds');
    const checkbox = screen.getByRole('button', { name: 'Not available: Water the beds' });
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    expect(document.querySelector('[data-checkbox="open"]')?.className).toContain('border-dashed');
    expect(screen.getByText('repeats +1w')).toBeTruthy();
    await userEvent.setup().click(checkbox);
    expect(screen.getByText('Repeating task. Complete it in Emacs.')).toBeTruthy();
    expect(api.saveNote).not.toHaveBeenCalled();
  });
});

describe('LOOP is repeating', () => {
  it('a LOOP task behaves as repeating', async () => {
    const task = mkTask({
      title: 'Water the beds',
      line: '* LOOP Water the beds',
      keyword: 'LOOP',
      scheduled: { date: '2026-12-20' },
    });
    const api = mkApi(unused, vi.fn());
    api.getTasks = () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks: [task] });
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly={false}
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Water the beds');
    const checkbox = screen.getByRole('button', { name: 'Not available: Water the beds' });
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    await userEvent.setup().click(checkbox);
    expect(screen.getByText('Repeating task. Complete it in Emacs.')).toBeTruthy();
    expect(api.saveNote).not.toHaveBeenCalled();
  });
});

describe('offline tap writes and queues nothing', () => {
  it('shows "Completing needs a connection." and never writes', async () => {
    const task = mkTask({ title: 'Order seed potatoes' });
    const saveNote = vi.fn();
    const api = mkApi(unused, saveNote);
    api.getTasks = () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks: [task] });
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online={false}
          readOnly={false}
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Order seed potatoes');
    const checkbox = screen.getByRole('button', { name: 'Not available: Order seed potatoes' });
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    await userEvent.setup().click(checkbox);
    expect(screen.getByText(OFFLINE_REASON)).toBeTruthy();
    expect(saveNote).not.toHaveBeenCalled();
  });
});

describe('read-only mode', () => {
  it('shows "Saving is paused, so tasks can\u2019t be completed." and never writes', async () => {
    const task = mkTask({ title: 'Order seed potatoes' });
    const saveNote = vi.fn();
    const api = mkApi(unused, saveNote);
    api.getTasks = () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks: [task] });
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Order seed potatoes');
    const checkbox = screen.getByRole('button', { name: 'Not available: Order seed potatoes' });
    expect(checkbox.getAttribute('aria-disabled')).toBe('true');
    await userEvent.setup().click(checkbox);
    expect(READ_ONLY_REASON).toBe("Saving is paused, so tasks can't be completed.");
    expect(screen.getByText("Saving is paused, so tasks can't be completed.")).toBeTruthy();
    expect(saveNote).not.toHaveBeenCalled();
  });

  it('still shows the fixed sentence even when the server has its own message', async () => {
    const task = mkTask({ title: 'Order seed potatoes' });
    const saveNote = vi.fn();
    const api = mkApi(unused, saveNote);
    api.getTasks = () => Promise.resolve({ rev: 'r1', builtAt: 't', tasks: [task] });
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly
          readOnlyMessage="The checkout is pinned by the admin for maintenance."
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    await screen.findByText('Order seed potatoes');
    const checkbox = screen.getByRole('button', { name: 'Not available: Order seed potatoes' });
    await userEvent.setup().click(checkbox);
    expect(screen.getByText(READ_ONLY_REASON)).toBeTruthy();
    expect(screen.queryByText('The checkout is pinned by the admin for maintenance.')).toBeNull();
    expect(saveNote).not.toHaveBeenCalled();
  });
});

describe('double tap saves once', () => {
  it('a second tap while the first is still saving writes nothing more', async () => {
    const task = mkTask();
    let resolveSave: (res: SaveResult) => void = () => undefined;
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi.fn(
      () =>
        new Promise<SaveResult>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
    act(() => resolveSave({ kind: 'saved', rev: 'r2', changed: true }));
    await flush();
    // Once lingering, a further tap is also ignored (one save per task).
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
  });
});

describe('anyWriteOut is true while the save is pending', () => {
  it('registers the save like every other writer, so anyWriteOut() sees it', async () => {
    const task = mkTask();
    let resolveSave: (res: SaveResult) => void = () => undefined;
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi.fn(
      () =>
        new Promise<SaveResult>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const h = setup(mkApi(getNote, saveNote));
    expect(anyWriteOut()).toBe(false);
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
    expect(anyWriteOut()).toBe(true);
    act(() => resolveSave({ kind: 'saved', rev: 'r2', changed: true }));
    await flush();
    expect(anyWriteOut()).toBe(false);
  });
});

describe('defence in depth, called directly through the hook', () => {
  it('writes nothing when readOnly is true', async () => {
    const task = mkTask();
    const getNote = vi.fn();
    const saveNote = vi.fn();
    const h = setup(mkApi(getNote, saveNote), { readOnly: true });
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).not.toHaveBeenCalled();
    expect(saveNote).not.toHaveBeenCalled();
  });

  it('writes nothing for a repeating task (completionEdit null)', async () => {
    const task = mkTask({
      title: 'Water the beds',
      line: '* TODO Water the beds',
      scheduled: { date: '2026-12-20', repeater: '+1w' },
    });
    const text = '* TODO Water the beds\nSCHEDULED: <2026-12-20 Sun +1w>\n';
    const getNote = vi.fn().mockResolvedValue(noteOf(task, text));
    const saveNote = vi.fn();
    const h = setup(mkApi(getNote, saveNote));
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).toHaveBeenCalledWith(task.noteId);
    expect(saveNote).not.toHaveBeenCalled();
  });
});

/** A journal task of `date`'s file; a queue entry for that date, waiting online. */
function journalTask(date: string, overrides: Partial<Task> = {}): Task {
  return mkTask({ journal: true, file: `journal/${date}.org`, ...overrides });
}
function waitingEntry(date: string): QueueEntry {
  return {
    v: 1,
    id: newEntryId(),
    capturedAt: '2026-12-20T09:00:00',
    date,
    target: 'journal-new-topic',
    text: 'Garden\nPlanted onions',
    device: 'd1',
    order: 1,
  };
}

describe('AC10: task checkboxes wait for that day\u2019s pending add (task 4.6)', () => {
  it('a direct complete() call for a task of the pending day writes nothing', async () => {
    const task = journalTask('2026-12-20', { title: 'Water the beds' });
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi.fn();
    const h = setup(mkApi(getNote, saveNote), { queueEntries: [waitingEntry('2026-12-20')] });
    act(() => h.result.current.complete(task));
    await flush();
    expect(getNote).not.toHaveBeenCalled();
    expect(saveNote).not.toHaveBeenCalled();
  });

  it('a task of another day, or a non-journal note, completes as usual', async () => {
    const other = journalTask('2026-12-21', { title: 'Order seed potatoes' });
    const getNote = vi.fn().mockResolvedValue(noteOf(other, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const h = setup(mkApi(getNote, saveNote), { queueEntries: [waitingEntry('2026-12-20')] });
    act(() => h.result.current.complete(other));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
  });

  it('the row shows the still-saving sentence and the checkbox is disabled, in the UI', async () => {
    const task = journalTask('2026-12-20', { title: 'Water the beds' });
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi.fn();
    const snapshot: TasksSnapshot = { rev: 'r1', builtAt: 't', tasks: [task] };
    const api: NotesApi = mkApi(getNote, saveNote);
    api.getTasks = () => Promise.resolve(snapshot);
    const client = createQueryClient();
    render(
      <QueryClientProvider client={client}>
        <TasksWithCompletion
          api={api}
          clock={CLOCK}
          onOpenTask={vi.fn()}
          online
          readOnly={false}
          queueEntries={[waitingEntry('2026-12-20')]}
          showToast={vi.fn()}
          openConflict={vi.fn()}
        />
      </QueryClientProvider>,
    );
    const button = (await screen.findByRole('button', {
      name: 'Not available: Water the beds',
    })) as HTMLButtonElement;
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.setup({ delay: null }).click(button);
    expect(saveNote).not.toHaveBeenCalled();
    await waitFor(() => screen.getByText(TASK_STILL_SAVING));
  });

  it('the hold ends once the entry fails: the checkbox works again', async () => {
    const task = journalTask('2026-12-20', { title: 'Water the beds' });
    const getNote = vi.fn().mockResolvedValue(noteOf(task, NOTE_TEXT));
    const saveNote = vi
      .fn()
      .mockResolvedValue({ kind: 'saved', rev: 'r2', changed: true } satisfies SaveResult);
    const failed: QueueEntry = {
      ...waitingEntry('2026-12-20'),
      failure: { message: 'Could not reach the server.', at: '2026-12-20T09:01:00' },
    };
    const h = setup(mkApi(getNote, saveNote), { queueEntries: [failed] });
    act(() => h.result.current.complete(task));
    await flush();
    expect(saveNote).toHaveBeenCalledTimes(1);
  });
});
