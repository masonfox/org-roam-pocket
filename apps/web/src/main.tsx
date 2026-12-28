import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { App, createApp } from './App';
import { listenForApiReload } from './api/dev-reload';
import { disableBrowserScrollRestoration } from './read/scroll-restore';
import { registerServiceWorker } from './sw/register';
import { ThemeProvider } from './theme/ThemeProvider';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
// tasks.md 7.3 fix: before anything else, so the browser's own back/forward
// restoration never runs (it raced `useRestoreScroll`, WebKit only: see
// scroll-restore.ts).
disableBrowserScrollRestoration();
// Live sync on (batch 10): the periodic pull and the server's sync state.
const app = createApp(undefined, undefined, true);
// Dev only (the review kit): its API reloaded, refetch without a page reload.
// A production build has no import.meta.hot: this is dropped from the bundle.
if (import.meta.hot) listenForApiReload(import.meta.hot, app.queryClient);
// The offline shell (batch 11): production builds only, never in dev or the review kit.
if (import.meta.env.PROD) registerServiceWorker();
// Match the URL before the first render, so the first paint is the screen
// (the router otherwise resolves after mounting and paints nothing first).
void app.router.load().finally(() => {
  createRoot(root).render(
    <StrictMode>
      <ThemeProvider>
        <App app={app} />
      </ThemeProvider>
    </StrictMode>,
  );
});
