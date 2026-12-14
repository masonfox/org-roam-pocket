import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { StoryPage } from './stories/StoryPage';
import { ThemeProvider } from './theme/ThemeProvider';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <StoryPage />
    </ThemeProvider>
  </StrictMode>,
);
