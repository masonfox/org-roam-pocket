import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { httpApi, type NotesApi } from './api/client';
import { createQueryClient } from './api/queries';
import type { Clock } from './journal/clock';
import { OfflineCache, withOfflineCache } from './offline/cache';
import { JournalQueue } from './offline/queue';
import { createAppRouter, type AppRouter } from './router';

const DEFAULT_API = httpApi();

/** A query client and a router for one app instance (main.tsx makes them up front). */
export function createApp(
  api: NotesApi = DEFAULT_API,
  /** The device clock; tests inject one (task 9.3). */
  clock?: Clock,
  /** Live sync (batch 10, RouterContext.live): on in the app, off by default for tests. */
  live = false,
  /** The device's queue and read caches (batch 11); tests inject their own. */
  offline: { queue?: JournalQueue; cache?: OfflineCache } = {},
): {
  queryClient: QueryClient;
  router: AppRouter;
  queue: JournalQueue;
} {
  const queryClient = createQueryClient();
  const cache = offline.cache ?? new OfflineCache();
  const queue = offline.queue ?? new JournalQueue(clock);
  return {
    queryClient,
    queue,
    router: createAppRouter({
      // Reads are kept on the device and answered from it offline (11.1).
      api: withOfflineCache(api, cache),
      queryClient,
      live,
      queue,
      cache,
      ...(clock ? { clock } : {}),
    }),
  };
}

/**
 * The app: server data through TanStack Query, screens through TanStack
 * Router on the hash history (design.md D14). The shell and the state the
 * screens share live in the root route (`shell/AppFrame.tsx`).
 */
export function App({
  api = DEFAULT_API,
  app,
}: {
  api?: NotesApi;
  /** Made by `createApp`; tests pass `api` and get a fresh one per render. */
  app?: ReturnType<typeof createApp>;
}) {
  const [{ queryClient, router }] = useState(() => app ?? createApp(api));
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
