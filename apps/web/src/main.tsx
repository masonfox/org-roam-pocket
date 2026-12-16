import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { App, createApp } from './App';
import { ThemeProvider } from './theme/ThemeProvider';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
const app = createApp();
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
