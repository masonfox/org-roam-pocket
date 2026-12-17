import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { App, createApp } from './App';
import { listenForApiReload } from './api/dev-reload';
import { ThemeProvider } from './theme/ThemeProvider';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
// Live sync on (batch 10): the periodic pull and the server's sync state.
const app = createApp(undefined, undefined, true);
// Dev only (the review kit): its API reloaded, refetch without a page reload.
// A production build has no import.meta.hot: this is dropped from the bundle.
if (import.meta.hot) listenForApiReload(import.meta.hot, app.queryClient);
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
