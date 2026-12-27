/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installDialogPolyfill, installMatchMedia, type FakeDarkQuery } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';
import { StoryPage } from './StoryPage';

let mq: FakeDarkQuery;
let restoreDialog: () => void;
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  mq.restore();
  restoreDialog();
});

describe('story page', () => {
  it('shows every core component and the proposed color samples', async () => {
    render(
      <ThemeProvider>
        <StoryPage />
      </ThemeProvider>,
    );
    for (const title of [
      'Theme',
      'Status and org syntax colors (proposed, for device review)',
      'Status indicator',
      'Org syntax sample',
      'Buttons',
      'Read / Edit toggle',
      'Search field',
      'Chips',
      'List rows',
      'Backlink rows (Linked from)',
      'Empty state',
      'Loading placeholders',
      'Toast',
      'Sheet',
    ]) {
      expect(screen.getByRole('heading', { level: 2, name: title })).toBeTruthy();
    }
    for (const token of ['--status-queued', '--status-error', '--org-todo', '--org-meta']) {
      expect(screen.getByText(token)).toBeTruthy();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Open the sheet' }));
    expect(screen.getByRole('dialog', { name: 'Link to MOC' })).toBeTruthy();
  });
});
