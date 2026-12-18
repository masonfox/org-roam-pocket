/** @vitest-environment jsdom */
/**
 * Tasks 4.3 and 8.4: the missing roam: link sheet, as a component test through
 * the note screen (in-memory API; the real API is in apps/web/test/create-flow.test.tsx).
 */
import { act, cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installDialogPolyfill } from '../test-utils';
import type { CreateRequest, CreateResult, NotesApi } from '../api/client';
import { renderWithQuery } from '../test-utils';
import { CREATE_NEEDS_CONNECTION as CREATE_OFFLINE } from '../editor/create-note';
import { MissingLinkSheet } from './MissingLinkSheet';
import { NoteScreen, NOTE_NOT_FOUND } from './NoteScreen';
import { api as fixtureApi, lookup, NOTE, renderNote } from './note-fixture';

let restoreDialog: () => void;
let online = true;
beforeEach(() => {
  restoreDialog = installDialogPolyfill();
  online = true;
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

describe('missing roam: link sheet (task 4.3)', () => {
  it('opens from a missing link, names the title, and offers the three actions', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /Frog Spawn/u }));
    const sheet = screen.getByRole('dialog', { name: "“Frog Spawn” doesn't exist yet" });
    const create = within(sheet).getByRole('button', { name: 'Create as Note (permanent)' });
    const template = within(sheet).getByRole('button', { name: 'Choose a template…' });
    const cancel = within(sheet).getByRole('button', { name: 'Cancel' });
    // Online, with the note's text from the server: both create actions work.
    expect((create as HTMLButtonElement).disabled).toBe(false);
    expect((template as HTMLButtonElement).disabled).toBe(false);
    expect((cancel as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(cancel);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has the eyebrow, a 24px title, a roam:/id: explanation and full-width 48px pills (C31)', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /Frog Spawn/u }));
    const sheet = screen.getByRole('dialog', { name: "“Frog Spawn” doesn't exist yet" });
    // The eyebrow is above the title, not part of the dialog's name.
    const eyebrow = sheet.querySelector('[data-sheet-eyebrow]')!;
    expect(eyebrow.textContent).toBe('Link to a missing note');
    expect(eyebrow.className).toContain('type-label');
    expect(eyebrow.className).toContain('uppercase');
    const title = within(sheet).getByRole('heading', { name: "“Frog Spawn” doesn't exist yet" });
    expect(title.className).toContain('type-title-sm');
    expect(title.className).toContain('fs-24');
    expect(eyebrow.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The body explains the roam: link and the id: link it becomes, as code.
    const explain = sheet.querySelector('[data-missing-explain]')!;
    expect([...explain.querySelectorAll('code')].map((c) => c.textContent)).toEqual([
      'roam:',
      'id:',
    ]);
    for (const name of ['Create as Note (permanent)', 'Choose a template…', 'Cancel']) {
      const b = within(sheet).getByRole('button', { name });
      expect(b.className).toContain('w-full');
      expect(b.className).toContain('rounded-pill');
      expect(b.className).toContain('min-h-12');
    }
  });

  it('spec: Offline (read-view): the create actions say "Creating notes needs a connection", live', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /Frog Spawn/u }));
    const sheet = screen.getByRole('dialog');
    act(() => {
      online = false;
      window.dispatchEvent(new Event('offline'));
    });
    expect(within(sheet).getByText(CREATE_OFFLINE)).toBeTruthy();
    expect(CREATE_OFFLINE).toBe('Creating notes needs a connection');
    for (const name of ['Create as Note (permanent)', 'Choose a template…']) {
      expect((within(sheet).getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(
        true,
      );
    }
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(within(sheet).queryByText(CREATE_OFFLINE)).toBeNull();
    expect(
      (
        within(sheet).getByRole('button', {
          name: 'Create as Note (permanent)',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it('spec: Create from a missing link: one request naming the tapped link; the new note opens', async () => {
    const sent: CreateRequest[] = [];
    const created = vi.fn();
    const api: NotesApi = {
      ...fixtureApi(NOTE),
      createNote: (body): Promise<CreateResult> => {
        sent.push(body);
        return Promise.resolve({
          kind: 'created',
          id: 'new-1',
          title: 'Frog Spawn',
          path: 'permanent/frog_spawn.org',
          rev: 'r2',
        });
      },
    };
    renderWithQuery(
      <NoteScreen
        id="note-1"
        api={api}
        lookup={lookup}
        onOpen={() => undefined}
        onCreated={created}
      />,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Frog Spawn/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Create as Note (permanent)' }));
    expect(sent).toEqual([
      {
        kind: 'note',
        title: 'Frog Spawn',
        now: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u),
        device: 'Browser',
        roam: { sourceId: 'note-1', baseRev: 'r1', ordinal: 0, raw: '[[roam:Frog Spawn]]' },
      },
    ]);
    expect(created).toHaveBeenCalledWith({
      id: 'new-1',
      title: 'Frog Spawn',
      path: 'permanent/frog_spawn.org',
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a duplicate file name: nothing created, the existing note named and offered', async () => {
    const opened = vi.fn();
    const api: NotesApi = {
      ...fixtureApi(NOTE),
      createNote: () =>
        Promise.resolve({
          kind: 'exists',
          path: 'permanent/frog_spawn.org',
          existing: { id: 'old-1', title: 'Frog spawn!', path: 'permanent/frog_spawn.org' },
        }),
    };
    renderWithQuery(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={opened} />);
    await userEvent.click(await screen.findByRole('button', { name: /Frog Spawn/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Create as Note (permanent)' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      '“Frog spawn!” already has this file name (permanent/frog_spawn.org). Nothing was created.',
    );
    await userEvent.click(within(alert).getByRole('button', { name: 'Open “Frog spawn!”' }));
    expect(opened).toHaveBeenCalledWith('old-1');
  });

  it('"Choose a template…" goes through the template choice with the title filled in', async () => {
    const sent: CreateRequest[] = [];
    const api: NotesApi = {
      ...fixtureApi(NOTE),
      createNote: (body) => {
        sent.push(body);
        return Promise.resolve({ kind: 'created', id: 'n', title: 'x', path: 'p', rev: 'r' });
      },
    };
    renderWithQuery(<NoteScreen id="note-1" api={api} lookup={lookup} onOpen={() => undefined} />);
    await userEvent.click(await screen.findByRole('button', { name: /Frog Spawn/u }));
    await userEvent.click(screen.getByRole('button', { name: 'Choose a template…' }));
    const sheet = screen.getByRole('dialog');
    await userEvent.click(within(sheet).getByRole('button', { name: /Person/u }));
    expect((within(sheet).getByRole('textbox') as HTMLInputElement).value).toBe('Frog Spawn');
    expect(within(sheet).getByText('people/frog_spawn.org')).toBeTruthy();
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create note' }));
    expect(sent).toMatchObject([
      { kind: 'person', title: 'Frog Spawn', roam: { sourceId: 'note-1', ordinal: 0 } },
    ]);
  });

  it('the sheet alone: closed when title is null; Escape closes', () => {
    const onClose = vi.fn();
    const props = {
      online: true,
      api: fixtureApi(NOTE),
      source: { id: 'note-1', rev: 'r1' },
      onCreated: () => undefined,
      onOpen: () => undefined,
      onClose,
    };
    const { rerender } = renderWithQuery(<MissingLinkSheet link={null} {...props} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(
      <MissingLinkSheet
        link={{ title: 'Pond Liner', raw: '[[roam:Pond Liner]]', ordinal: 0 }}
        {...props}
      />,
    );
    const cancel = new Event('cancel', { cancelable: true });
    act(() => {
      screen.getByRole('dialog').dispatchEvent(cancel);
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('an id link with no note explains it could not be found', async () => {
    await renderNote();
    await userEvent.click(screen.getByRole('button', { name: /a lost note/u }));
    expect(screen.getByRole('status').textContent).toBe(NOTE_NOT_FOUND);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
