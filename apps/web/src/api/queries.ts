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
  note: (id: string) => ['note', id] as const,
};

/** The index snapshot (`GET /api/index`): Find, the link picker, link resolution, Recent. */
export const indexQuery = (api: NotesApi) =>
  queryOptions({
    queryKey: queryKeys.index,
    queryFn: ({ signal }) => api.getIndex(signal),
  });

/**
 * One note (`GET /api/notes/:id`). Dropped from the cache as soon as its
 * screen closes, so opening a note always loads it again (as before: no
 * cached note is shown first).
 */
export const noteQuery = (api: NotesApi, id: string) =>
  queryOptions({
    queryKey: queryKeys.note(id),
    // Shown, so the device's copy may answer offline (`fromCache`, PC).
    queryFn: ({ signal }) => (api.readNote ? api.readNote(id, signal) : api.getNote(id, signal)),
    gcTime: 0,
  });
