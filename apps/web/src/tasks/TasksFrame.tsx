/**
 * `TasksFrame` (design.md D8, tasks.md 2.1-2.2): the Tasks screen's real
 * header and its one tasks query, both in the main chunk, so code and data
 * load in parallel instead of the old "Loading tasks…" (code) followed by
 * "Loading…" (data) under no header. The lazy completion screen
 * (`TasksWithCompletion` / `TasksScreen`) gets this query as a prop instead
 * of starting its own (a second observer would fetch twice, since
 * `tasksQuery` sets `refetchOnMount: 'always'`).
 *
 * This frame owns the one wait (design 9) that covers both the code and the
 * data loading: the lazy screen's own `onReady` tells it when the code is
 * ready, so the wait clock does not restart when the fallback is swapped.
 */
import { useCallback, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { tasksQuery } from '../api/queries';
import { lazyWithRetry } from '../loading/lazyWithRetry';
import { Placeholder, WaitStatus } from '../loading/Placeholder';
import { useWait } from '../loading/useWait';
import { ScreenRow, ShellStatus } from '../shell/chrome';
import type { TasksWithCompletionProps } from './completion';

const TasksWithCompletion = lazyWithRetry<TasksWithCompletionProps>(
  () => import('./completion').then((m) => ({ default: m.TasksWithCompletion })),
  { message: 'Could not load tasks.' },
);

export type TasksFrameProps = Omit<TasksWithCompletionProps, 'query' | 'hideHeader' | 'onReady'>;

/**
 * The one wait covers the code and the data together (tasks.md 2.1/2.2):
 * waiting while either has not finished, done only once both have.
 */
export function tasksFrameActive(
  codeReady: boolean,
  queryStatus: 'pending' | 'error' | 'success',
): boolean {
  return !codeReady || queryStatus === 'pending';
}

/** What `AppFrame` renders for `#/tasks` (the lazy screen is wired in, below). */
export function TasksFrame(props: TasksFrameProps) {
  const query = useQuery(tasksQuery(props.api));
  const [codeReady, setCodeReady] = useState(false);
  const onReady = useCallback(() => setCodeReady(true), []);
  const active = tasksFrameActive(codeReady, query.status);
  const wait = useWait(active, 'tasks');
  // B6 gap fix: this frame draws the real header, so the lazy screen (which
  // skips its own) hands focus here as its last resort when a row leaves
  // with nothing left to focus, never `body`.
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <div data-tasks-frame>
      <ScreenRow>
        <h1 ref={headingRef} tabIndex={-1} className="type-label m-0 text-muted uppercase">
          Tasks
        </h1>
        <ShellStatus />
      </ScreenRow>
      {active && wait !== 'quiet' && (
        <div className="mt-4">
          <Placeholder variant="tasks" />
        </div>
      )}
      {active && <WaitStatus show={wait === 'status'} text="Loading tasks…" />}
      <TasksWithCompletion
        {...props}
        query={query}
        hideHeader
        onReady={onReady}
        fallbackFocusRef={headingRef}
      />
    </div>
  );
}
