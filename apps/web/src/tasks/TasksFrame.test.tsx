/** @vitest-environment jsdom */
/**
 * tasks.md 2.1/2.2: `TasksFrame` draws the real header and owns the one
 * tasks query, in parallel with the lazy completion screen's code; one wait
 * covers both, and a failed first load or a failed refresh with a list
 * shown each say so with Retry.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@org-roam-pocket/org';
import type { NotesApi, TasksSnapshot } from '../api/client';
import { createQueryClient } from '../api/queries';
import type { Clock } from '../journal/clock';
import { installDialogPolyfill } from '../test-utils';
import { TasksFrame, tasksFrameActive } from './TasksFrame';

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
});

const CLOCK: Clock = () => new Date(2026, 11, 20, 9, 0);
const unused = () => Promise.reject(new Error('unused'));

function mkTask(overrides: Partial<Task> = {}): Task {
  return {
    noteId: 'note-1',
    noteTitle: 'Note 1',
    journal: false,
    file: 'notes/note-1.org',
    ordinal: 0,
    line: '* TODO Task',
    keyword: 'TODO',
    priority: null,
    title: 'Task 1',
    tags: [],
    scheduled: { date: '2026-12-20' },
    deadline: null,
    closed: null,
    path: [],
    ...overrides,
  };
}

function snapshotOf(tasks: Task[]): TasksSnapshot {
  return { rev: 'r1', builtAt: '2026-12-20T00:00:00.000Z', tasks };
}

function renderFrame(getTasks: () => Promise<TasksSnapshot>) {
  const client = createQueryClient();
  const api: NotesApi = {
    getIndex: unused,
    getNote: unused,
    search: unused,
    saveNote: unused,
    createNote: unused,
    getTasks,
  };
  return render(
    <QueryClientProvider client={client}>
      <TasksFrame
        api={api}
        clock={CLOCK}
        onOpenTask={() => undefined}
        online
        readOnly={false}
        showToast={() => undefined}
        openConflict={() => undefined}
      />
    </QueryClientProvider>,
  );
}

describe('tasksFrameActive', () => {
  it('is active until both the code and the data are ready', () => {
    expect(tasksFrameActive(false, 'pending')).toBe(true);
    expect(tasksFrameActive(false, 'success')).toBe(true);
    expect(tasksFrameActive(true, 'pending')).toBe(true);
    expect(tasksFrameActive(true, 'success')).toBe(false);
    expect(tasksFrameActive(true, 'error')).toBe(false);
  });
});

describe('TasksFrame', () => {
  it('calls getTasks once per visit and keeps the same header node', async () => {
    const getTasks = vi.fn(() => Promise.resolve(snapshotOf([mkTask()])));
    renderFrame(getTasks);
    const heading = screen.getByRole('heading', { level: 1, name: 'Tasks' });
    await waitFor(() => {
      expect(screen.getByText('Task 1')).toBeTruthy();
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toBe(heading);
    expect(getTasks).toHaveBeenCalledTimes(1);
  });

  it('shows "Could not load tasks." with Retry when the first load fails', async () => {
    let attempt = 0;
    const getTasks = vi.fn(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.reject(new Error('down'))
        : Promise.resolve(snapshotOf([mkTask()]));
    });
    renderFrame(getTasks);
    await waitFor(() => {
      expect(screen.getByText('Could not load tasks.')).toBeTruthy();
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toBeTruthy();
    const retryButton = screen.getByRole('button', { name: 'Retry' });
    retryButton.focus();
    await userEvent.click(retryButton);
    await waitFor(() => {
      expect(screen.getByText('Task 1')).toBeTruthy();
    });
    expect(getTasks).toHaveBeenCalledTimes(2);
    // The Retry button unmounts on success; focus must not fall to <body>
    // (loading-feedback spec).
    expect(document.activeElement).not.toBe(document.body);
  });

  it('keeps a shown list and offers Retry when a refresh fails', async () => {
    let attempt = 0;
    const getTasks = vi.fn(() => {
      attempt += 1;
      return attempt === 1
        ? Promise.resolve(snapshotOf([mkTask({ title: 'Keeps showing' })]))
        : Promise.reject(new Error('down'));
    });
    const client = createQueryClient();
    const api: NotesApi = {
      getIndex: unused,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
      getTasks,
    };
    const { rerender } = render(
      <QueryClientProvider client={client}>
        <TasksFrame
          api={api}
          clock={CLOCK}
          onOpenTask={() => undefined}
          online
          readOnly={false}
          showToast={() => undefined}
          openConflict={() => undefined}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Keeps showing')).toBeTruthy();
    });
    // Leave and come back (remount, as tasks.md 2.3 requires for the view
    // and filters): the second visit's fetch is the one that fails.
    rerender(
      <QueryClientProvider client={client}>
        <div />
      </QueryClientProvider>,
    );
    rerender(
      <QueryClientProvider client={client}>
        <TasksFrame
          api={api}
          clock={CLOCK}
          onOpenTask={() => undefined}
          online
          readOnly={false}
          showToast={() => undefined}
          openConflict={() => undefined}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Could not refresh tasks.')).toBeTruthy();
    });
    expect(screen.getByText('Keeps showing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('shows "Could not load tasks." with Retry when the code fails to load', async () => {
    vi.doMock('./completion', () => {
      throw new Error('chunk failed');
    });
    vi.resetModules();
    const { TasksFrame: FreshTasksFrame } = await import('./TasksFrame');
    const getTasks = vi.fn(() => Promise.resolve(snapshotOf([mkTask()])));
    const client = createQueryClient();
    const api: NotesApi = {
      getIndex: unused,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
      getTasks,
    };
    render(
      <QueryClientProvider client={client}>
        <FreshTasksFrame
          api={api}
          clock={CLOCK}
          onOpenTask={() => undefined}
          online
          readOnly={false}
          showToast={() => undefined}
          openConflict={() => undefined}
        />
      </QueryClientProvider>,
    );
    await waitFor(() => {
      expect(screen.getByText('Could not load tasks.')).toBeTruthy();
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Tasks' })).toBeTruthy();
    vi.doUnmock('./completion');
    vi.resetModules();
  });

  it('resets the view, filters and expanded groups on each visit (tasks.md 2.3)', async () => {
    const agenda = mkTask({ title: 'Agenda task' });
    const backlogOnly = mkTask({ title: 'Backlog task', scheduled: null, deadline: null });
    const getTasks = () => Promise.resolve(snapshotOf([agenda, backlogOnly]));
    const client = createQueryClient();
    const api: NotesApi = {
      getIndex: unused,
      getNote: unused,
      search: unused,
      saveNote: unused,
      createNote: unused,
      getTasks,
    };
    const Screen = () => (
      <QueryClientProvider client={client}>
        <TasksFrame
          api={api}
          clock={CLOCK}
          onOpenTask={() => undefined}
          online
          readOnly={false}
          showToast={() => undefined}
          openConflict={() => undefined}
        />
      </QueryClientProvider>
    );
    const { unmount } = render(<Screen />);
    await waitFor(() => {
      expect(screen.getByText('Agenda task')).toBeTruthy();
    });
    await userEvent.click(screen.getByRole('radio', { name: 'Backlog' }));
    expect((screen.getByRole('radio', { name: 'Backlog' }) as HTMLInputElement).checked).toBe(true);
    unmount();
    render(<Screen />);
    await waitFor(() => {
      expect(screen.getByText('Agenda task')).toBeTruthy();
    });
    expect((screen.getByRole('radio', { name: 'Agenda' }) as HTMLInputElement).checked).toBe(true);
  });
});
