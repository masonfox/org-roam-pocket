import { QueryClient, queryOptions } from '@tanstack/react-query';
import type { NotesApi } from './client';

/**
 * Server data through TanStack Query (design.md D14). The defaults keep the
 * behaviour the hand-written loading had: no automatic retry, no refetch on
 * focus, reconnect or remount (batch 10 decides refetch-on-focus and
 * intervals), and requests go out whatever `navigator.onLine` says, so an
 * offline load fails and shows its error with Retry instead of waiting.
 * Data is fresh until something refetches it on purpose.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        refetchOnMount: false,
        networkMode: 'always',
      },
    },
  });
}

/** Query keys: one place, so a write can update or invalidate what it changed. */
export const queryKeys = {
  index: ['index'] as const,
  tasks: ['tasks'] as const,
  note: (id: string) => ['note', id] as const,
};

/** The index snapshot (`GET /api/index`): Find, the link picker, link resolution, Recent. */
export const indexQuery = (api: NotesApi) =>
  queryOptions({
    queryKey: queryKeys.index,
    queryFn: ({ signal }) => api.getIndex(signal),
  });

/**
 * The task list (`GET /api/tasks`), for the Tasks screen. Unlike the index it
 * is read again on every mount (the screen shows the last list at once and
 * replaces it when the server answers): any write anywhere can add, change or
 * complete a task, and the list is cheap to serve. With no answer at all the
 * device's copy comes back marked `fromCache` (`withOfflineCache`).
 */
export const tasksQuery = (api: NotesApi) =>
  queryOptions({
    queryKey: queryKeys.tasks,
    queryFn: ({ signal }) => {
      if (!api.getTasks) throw new Error('This API cannot list tasks.');
      return api.getTasks(signal);
    },
    staleTime: 0,
    refetchOnMount: 'always',
  });

/**
 * One note (`GET /api/notes/:id`). Dropped from the cache as soon as its
 * screen closes, so opening a note always loads it again (as before: no
 * cached note is shown first as an editing base). `gcTime: 0` stays even
 * with session previews (loading-continuity, design.md decision 1): a
 * separate `PreviewMemory` (`api/preview-memory.ts`) may show the last
 * server copy at once, read-only, while this query still starts a fresh
 * GET and this cache entry is still dropped on close. This supersedes the
 * archived "no cached note shown first" rule for display only; a fresh read
 * is still the only editing base.
 */
export const noteQuery = (api: NotesApi, id: string) =>
  queryOptions({
    queryKey: queryKeys.note(id),
    // Shown, so the device's copy may answer offline (`fromCache`, PC).
    queryFn: ({ signal }) => (api.readNote ? api.readNote(id, signal) : api.getNote(id, signal)),
    gcTime: 0,
  });
