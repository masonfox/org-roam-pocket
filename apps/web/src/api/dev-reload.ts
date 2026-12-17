/**
 * Dev builds only (the review kit, `npm run dev`; Mason's request, batch 9
 * round 2): when the kit reloads its API in place after a server code change,
 * it sends this custom event over Vite's dev websocket. The app then
 * invalidates its Query cache: the index and every open note are fetched
 * again without a page reload, so open fields, composers and drafts stay as
 * they are. A screen that met the kit's brief 503 `restarting` meanwhile
 * shows its usual restarting text and is fetched again here too.
 *
 * Wired only behind `import.meta.hot` (main.tsx), which a production build
 * replaces with `undefined`: none of this reaches the production bundle.
 */
import type { QueryClient } from '@tanstack/react-query';

/** The custom event the review kit sends after its API reloaded. */
export const API_RELOADED_EVENT = 'orp:api-reloaded';

/** The page's console line, once per reload. */
export const API_RELOADED_LOG = 'Pocket (dev): the API reloaded; refreshing data.';

/** The part of Vite's `import.meta.hot` this needs. */
export interface DevHot {
  on(event: string, cb: () => void): void;
}

/** On every reload of the kit's API: one console line, then every query invalidated. */
export function listenForApiReload(hot: DevHot, client: QueryClient): void {
  hot.on(API_RELOADED_EVENT, () => {
    console.info(API_RELOADED_LOG);
    void client.invalidateQueries();
  });
}
