/** @vitest-environment jsdom */
/**
 * Read view "Follow a resolved link": a body link opens its note, and the
 * header Back returns to the note the link was followed from.
 */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { IndexNode, IndexSnapshot, NotesApi } from '../api/client';
import { installMatchMedia } from '../test-utils';
import { ThemeProvider } from '../theme/ThemeProvider';

const node = (id: string, title: string): IndexNode => ({
  id,
  title,
  aliases: [],
  file: `permanent/${id}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
});

const INDEX: IndexSnapshot = {
  rev: 'r',
  builtAt: '2026-12-14T00:00:00.000Z',
  nodes: [node('src', 'Source Meadow'), node('dst', 'Target Orchard')],
  links: [],
};

const BODIES: Record<string, string> = {
  src: 'Walk on to [[id:dst][the orchard]].\n',
  dst: 'Apples.\n',
};

const api: NotesApi = {
  getIndex: () => Promise.resolve(INDEX),
  search: () => Promise.reject(new Error('unused')),
  createNote: () => Promise.reject(new Error('unused')),
  saveNote: () => Promise.reject(new Error('unused')),
  getNote: (id) => {
    const n = INDEX.nodes.find((x) => x.id === id)!;
    return Promise.resolve({
      ...n,
      rev: 'r',
      text: `#+title: ${n.title}\n\n${BODIES[id]}`,
      backlinks: [],
    });
  },
};

afterEach(cleanup);

describe('follow a resolved link and come back', () => {
  it('opens the linked note, and Back returns to the source note', async () => {
    const mq = installMatchMedia(false);
    window.history.replaceState(null, '', '#/note/src');
    const { App } = await import('../App');
    const user = userEvent.setup();
    render(
      <ThemeProvider>
        <App api={api} />
      </ThemeProvider>,
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    await user.click(screen.getByRole('link', { name: 'the orchard' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Target Orchard' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^Back to /u }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Source Meadow' })).toBeTruthy();
    expect(window.location.hash).toBe('#/note/src');
    mq.restore();
  });
});
