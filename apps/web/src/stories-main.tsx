import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { ThemeProvider } from './theme/ThemeProvider';
import { ThemeSwitcher } from './theme/ThemeSwitcher';

const root = document.getElementById('root');
if (!root) throw new Error('missing #root');
createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <ThemeSwitcher />
    </ThemeProvider>
  </StrictMode>,
);
