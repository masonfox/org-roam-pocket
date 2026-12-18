/** @vitest-environment jsdom */
/**
 * Batch 8 end to end: the app against the REAL API over a fixture remote
 * (fixtures/read-view). Creation from the New tab (each template), Find, the
 * link picker and the missing-link sheet; the written file equals the preview
 * apart from the ID; the new note opens in Edit with the cursor at the end.
 */
import { execFileSync } from 'node:child_process';
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type NotesApi } from '../src/api/client';
import { App } from '../src/App';
import { TEMPLATES } from '@org-roam-pocket/org';
import { placeholderPreview, PREVIEW_ID, SAMPLE_TITLE } from '../src/create/CreateFlow';
import { NOTE_CREATED_RECONNECTING, SERVER_RESTARTING } from '../src/read/NoteScreen';
import { markOpenedEntry } from '../src/shell/history';
import {
  appReady,
  installDialogPolyfill,
  installMatchMedia,
  type FakeDarkQuery,
} from '../src/test-utils';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { READ_VIEW, startFixtureApi, type FixtureApi } from './fixture-api';

let mq: FakeDarkQuery;
let restoreDialog: () => void;
let fx: FixtureApi;

beforeAll(async () => {
  // jsdom has no layout: CodeMirror measures ranges when scrolling the cursor into view.
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
  fx = await startFixtureApi(READ_VIEW);
  // The editor is loaded lazily by the app: load it once up front, so a test
  // waits for creation itself (a real git commit and push), not a module load.
  await import('../src/editor/EditorScreen');
});

/**
 * The fixture API with every creation's promise kept: a test awaits the write
 * (a real commit and push, slow under load) as a signal, with no time limit
 * of its own.
 */
function tracked(base: NotesApi = fx.api) {
  const pending: Promise<unknown>[] = [];
  const api: NotesApi = {
    ...base,
    createNote(body) {
      const p = base.createNote(body);
      pending.push(p);
      return p;
    },
  };
  return {
    api,
    created: async () => {
      await act(async () => {
        await Promise.all(pending);
      });
    },
  };
}

/** The template cards (the shell's tab bar is a list too). */
const cards = () => screen.getByRole('list', { name: 'Templates' });
afterAll(async () => {
  await fx.close();
});
beforeEach(() => {
  window.localStorage.clear();
  mq = installMatchMedia(false);
  restoreDialog = installDialogPolyfill();
});
afterEach(async () => {
  cleanup();
  await fx.settled();
  mq.restore();
  restoreDialog();
  vi.restoreAllMocks();
  window.location.hash = '';
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const show = (path: string) =>
  execFileSync('git', ['-C', fx.remote.bare, 'show', `main:${path}`], { encoding: 'utf8' });
const fileOnRemote = (path: string) =>
  execFileSync('git', ['-C', fx.remote.bare, 'cat-file', 'blob', `main:${path}`], {
    encoding: 'utf8',
  });

async function openApp(hash: string, api: NotesApi = fx.api) {
  act(() => {
    window.location.hash = hash;
    markOpenedEntry();
  });
  render(
    <ThemeProvider>
      <App api={api} />
    </ThemeProvider>,
  );
  await appReady();
}

/**
 * The editor of the note just opened. After a create the client re-reads the
 * index and the note through the real API and git, which can take well over
 * findBy's default second under a full parallel run (the review W test failed
 * that way twice in batch 9's full runs): a generous ceiling, as WAIT elsewhere.
 */
async function editorView(): Promise<EditorView> {
  const content = await screen.findByRole('textbox', { name: 'Note text' }, { timeout: 30_000 });
  const view = EditorView.findFromDOM(content);
  if (!view) throw new Error('no editor');
  return view;
}

describe('New tab', () => {
  it('spec: Choose a template: four cards with their folders, and the journal shortcut below', async () => {
    await openApp('#/new');
    expect(screen.getByRole('heading', { level: 2, name: 'Choose a template' })).toBeTruthy();
    const rows = within(cards()).getAllByRole('button');
    const parts = (r: HTMLElement) =>
      ['title', 'detail', 'meta']
        .map((p) => r.querySelector(`[data-card-${p}]`)?.textContent)
        .join(' | ');
    expect(rows.map(parts)).toEqual([
      'Note | title and created date | permanent/',
      'Literature | with a source line | literature/ · :literature:',
      'Map of content | adds (MOC) and a Notes heading | maps/ · :moc:',
      'Person | created date only | people/ · :person:',
    ]);
    const journal = screen.getByRole('button', { name: /Or add a topic to today.s journal/u });
    expect((journal as HTMLButtonElement).disabled).toBe(false);
  });

  for (const [card, kind, title, path] of [
    ['Note', 'note', 'Sample Trellis', 'permanent/sample_trellis.org'],
    ['Literature', 'literature', 'Sample Seed Catalogue', 'literature/sample_seed_catalogue.org'],
    ['Map of content', 'moc', 'Sample Herbs', 'maps/sample_herbs.org'],
    ['Person', 'person', 'Lee Example', 'people/lee_example.org'],
  ] as const) {
    it(`spec: Preview matches output (${kind}): the written file is the preview apart from the ID`, async () => {
      const t = tracked();
      await openApp('#/new', t.api);
      await userEvent.click(screen.getByRole('button', { name: new RegExp(`^\\w*${card}`, 'u') }));
      await waitFor(() => expect(window.location.hash).toBe(`#/new/${kind}`));
      const field = await screen.findByRole('textbox');
      const create = screen.getByRole('button', { name: 'Create note' }) as HTMLButtonElement;
      expect(create.disabled).toBe(true);
      await userEvent.type(field, title);
      expect(create.disabled).toBe(false);
      expect(document.querySelector('[data-preview-path]')?.textContent).toBe(path);
      const preview = document.querySelector('[data-preview-text]')?.textContent ?? '';
      expect(preview).toContain(`:ID:       ${PREVIEW_ID}\n`);
      await userEvent.click(create);
      await t.created();
      // The new note opens in Edit.
      const view = await editorView();
      const id = decodeURIComponent(window.location.hash.replace(/^#\/note\//u, ''));
      expect(id).toMatch(UUID);
      const written = fileOnRemote(path);
      expect(written).toBe(preview.replace(PREVIEW_ID, id));
      // Cursor at the end of the body, the text focused.
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
      expect(view.hasFocus).toBe(true);
    });
  }

  it('spec: Open after create: Edit mode, status Saving then Saved; Back goes to the cards', async () => {
    const seen: string[] = [];
    const api: NotesApi = {
      ...fx.api,
      async createNote(body) {
        await waitFor(() =>
          expect(document.querySelector('[data-status="saving"]')).not.toBeNull(),
        );
        seen.push('saving');
        return fx.api.createNote(body);
      },
    };
    const t = tracked(api);
    await openApp('#/new', t.api);
    await userEvent.click(screen.getByRole('button', { name: /Map of content/u }));
    await userEvent.type(await screen.findByRole('textbox'), 'Sample Pond Plants');
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }));
    await t.created();
    const view = await editorView();
    expect(view.state.doc.toString()).toMatch(/#\+title: Sample Pond Plants \(MOC\)\n/u);
    expect(seen).toEqual(['saving']);
    await waitFor(() => expect(document.querySelector('[data-status="saving"]')).toBeNull());
    expect(document.querySelector('[data-status="saved"]')).not.toBeNull();
    // Back: the title step was replaced by the note, so Back returns to the cards.
    await userEvent.click(screen.getByRole('button', { name: /^Back to /u }));
    await waitFor(() => expect(window.location.hash).toBe('#/new'));
    expect(await screen.findByRole('button', { name: /Map of content/u })).toBeTruthy();
  });

  it('spec: Duplicate title: nothing written, the existing note named and offered', async () => {
    const before = await fx.remoteHead();
    const t = tracked();
    await openApp('#/new/note?title=Compost+basics', t.api);
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Compost basics');
    await userEvent.click(screen.getByRole('button', { name: 'Create note' }));
    await t.created();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      '“Compost basics” already has this file name (permanent/compost_basics.org). Nothing was created.',
    );
    expect(await fx.remoteHead()).toBe(before);
    await userEvent.click(within(alert).getByRole('button', { name: 'Open “Compost basics”' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Compost basics' })).toBeTruthy();
  });

  it('C35: New person names the step, labels the field "Name" and shows "Will write" with placeholders before a name', async () => {
    await openApp('#/new/person');
    expect(screen.getByRole('heading', { level: 2, name: 'New person' })).toBeTruthy();
    const field = screen.getByLabelText('Name') as HTMLInputElement;
    expect(field.placeholder).not.toBe('');
    expect(screen.getByRole('button', { name: 'Templates' })).toBeTruthy();
    const parent = screen.getByRole('button', { name: /Choose a parent MOC/u });
    expect(parent.textContent).toContain('Parent MOC');
    expect(parent.textContent).toContain('None');
    const region = screen.getByRole('region', { name: 'Will write' });
    expect(region.querySelector('[data-preview]')?.hasAttribute('data-placeholder')).toBe(true);
    expect(region.querySelector('[data-preview-path]')?.textContent).toBe('people/‹name›.org');
    const text = region.querySelector('[data-preview-text]')?.textContent ?? '';
    expect(text).toMatch(
      /^:PROPERTIES:\n:ID: {7}\(new ID on create\)\n:END:\n#\+title: ‹name›\n#\+created: \[\d{4}-\d\d-\d\d \w{3}\]\n#\+filetags: :person:\n/u,
    );
    const create = screen.getByRole('button', { name: 'Create note' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    await userEvent.type(field, 'Robin Sample');
    expect(create.disabled).toBe(false);
    expect(region.querySelector('[data-preview]')?.hasAttribute('data-placeholder')).toBe(false);
    expect(region.querySelector('[data-preview-path]')?.textContent).toBe(
      'people/robin_sample.org',
    );
    expect(region.querySelector('[data-preview-text]')?.textContent).toContain(
      '#+title: Robin Sample\n',
    );
  });

  it('C35: a MOC placeholder keeps the (MOC) suffix the title gets', async () => {
    await openApp('#/new/moc');
    expect(screen.getByRole('heading', { level: 2, name: 'New map of content' })).toBeTruthy();
    expect(screen.getByLabelText('Title')).toBeTruthy();
    expect(document.querySelector('[data-preview-path]')?.textContent).toBe('maps/‹title›.org');
    expect(document.querySelector('[data-preview-text]')?.textContent).toContain(
      '#+title: ‹title› (MOC)\n',
    );
  });

  it('C35: every template kind swaps the sample title for the slot in the placeholder preview', () => {
    const now = { year: 2026, month: 5, day: 14, hour: 9, minute: 39 };
    for (const { kind } of TEMPLATES) {
      const { text } = placeholderPreview(kind, now, '‹slot›');
      expect(text, kind).toContain('#+title: ‹slot›');
      expect(text, kind).not.toContain(SAMPLE_TITLE);
    }
  });

  it('Create stays disabled until the title has a letter or digit; the reason is shown', async () => {
    await openApp('#/new/person');
    const field = screen.getByRole('textbox');
    const create = screen.getByRole('button', { name: 'Create note' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(screen.getByText('Type a title.')).toBeTruthy();
    await userEvent.type(field, '   ');
    expect(create.disabled).toBe(true);
    await userEvent.type(field, '???');
    expect(create.disabled).toBe(true);
    expect(screen.getByText('The title needs a letter or digit to make a file name.')).toBeTruthy();
  });

  it('offline: cards and Create are disabled with "Creating notes needs a connection"', async () => {
    let online = false;
    vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online);
    await openApp('#/new');
    expect(screen.getByText('Creating notes needs a connection')).toBeTruthy();
    for (const b of within(cards()).getAllByRole('button')) {
      expect((b as HTMLButtonElement).disabled).toBe(true);
    }
    cleanup();
    await openApp('#/new/note?title=Anything');
    const create = screen.getByRole('button', { name: 'Create note' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(create.getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('Creating notes needs a connection')).toBeTruthy();
    act(() => {
      online = true;
      window.dispatchEvent(new Event('online'));
    });
    expect(create.disabled).toBe(false);
  });
});

describe('create entry points', () => {
  it('spec: Create from search: the template chooser opens with the query as the title', async () => {
    await openApp('#/find');
    await userEvent.type(screen.getByRole('searchbox'), 'Sample Cold Frame');
    const create = await screen.findByRole('button', { name: 'Create note “Sample Cold Frame”' });
    await userEvent.click(create);
    await waitFor(() => expect(window.location.hash).toBe('#/new?title=Sample+Cold+Frame'));
    await userEvent.click(screen.getByRole('button', { name: /^Note\b/u }));
    await waitFor(() => expect(window.location.hash).toBe('#/new/note?title=Sample+Cold+Frame'));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('Sample Cold Frame');
    expect(document.querySelector('[data-preview-path]')?.textContent).toBe(
      'permanent/sample_cold_frame.org',
    );
  });

  it('spec: Create from the picker: the editor contains an id link to the new note', async () => {
    const t = tracked();
    await openApp(`#/note/${encodeURIComponent(fx.idOf('Raised bed layout'))}`, t.api);
    await userEvent.click(await screen.findByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    const end = view.state.doc.length;
    act(() => view.dispatch({ selection: { anchor: end } }));
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const picker = await screen.findByRole('dialog', { name: 'Insert link' });
    await userEvent.type(within(picker).getByRole('combobox'), 'Sample Hedge');
    await userEvent.click(
      within(picker).getByRole('button', { name: 'Create note “Sample Hedge”' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'New note' });
    await userEvent.click(within(sheet).getByRole('button', { name: /^Note\b/u }));
    expect((within(sheet).getByRole('textbox') as HTMLInputElement).value).toBe('Sample Hedge');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create note' }));
    await t.created();
    await waitFor(() =>
      expect(view.state.doc.toString()).toMatch(/\[\[id:[0-9a-f-]{36}\]\[Sample Hedge\]\]$/u),
    );
    const id =
      /\[\[id:([0-9a-f-]{36})\]\[Sample Hedge\]\]$/u.exec(view.state.doc.toString())?.[1] ?? '';
    expect(id).toMatch(UUID);
    expect(show('permanent/sample_hedge.org')).toContain(`:ID:       ${id}`);
    expect(screen.queryByRole('dialog', { name: 'New note' })).toBeNull();
  });

  it('a duplicate title from the picker offers "Link to “X”": the existing note is linked, the editor stays (Q76)', async () => {
    const before = await fx.remoteHead();
    const t = tracked();
    const source = fx.idOf('Raised bed layout');
    await openApp(`#/note/${encodeURIComponent(source)}`, t.api);
    await userEvent.click(await screen.findByRole('radio', { name: 'Edit' }));
    const view = await editorView();
    const end = view.state.doc.length;
    act(() => view.dispatch({ selection: { anchor: end } }));
    fireEvent.keyDown(view.contentDOM, { key: 'k', ctrlKey: true });
    const picker = await screen.findByRole('dialog', { name: 'Insert link' });
    // Not the exact title (the create row is offered), but the same file name.
    await userEvent.type(within(picker).getByRole('combobox'), 'Compost basics!');
    await userEvent.click(
      within(picker).getByRole('button', { name: 'Create note “Compost basics!”' }),
    );
    const sheet = await screen.findByRole('dialog', { name: 'New note' });
    await userEvent.click(within(sheet).getByRole('button', { name: /^Note\b/u }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Create note' }));
    await t.created();
    const alert = await within(sheet).findByRole('alert');
    expect(within(alert).queryByRole('button', { name: /^Open/u })).toBeNull();
    await userEvent.click(within(alert).getByRole('button', { name: 'Link to “Compost basics”' }));
    const existing = fx.idOf('Compost basics');
    await waitFor(() =>
      expect(view.state.doc.toString().endsWith(`[[id:${existing}][Compost basics]]`)).toBe(true),
    );
    // Still in this note's editor; nothing was created.
    expect(window.location.hash).toBe(`#/note/${encodeURIComponent(source)}`);
    expect(screen.queryByRole('dialog', { name: 'New note' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Note text' })).toBeTruthy();
    expect(await fx.remoteHead()).toBe(before);
  });
});

describe('spec: Create from a missing link (task 8.4)', () => {
  it('creates the Note and rewrites only the tapped roam link, in one commit; the new note opens', async () => {
    const source = 'permanent/compost_basics.org';
    const before = fileOnRemote(source);
    const head = await fx.remoteHead();
    const t = tracked();
    await openApp(`#/note/${encodeURIComponent(fx.idOf('Compost basics'))}`, t.api);
    await userEvent.click(await screen.findByRole('button', { name: /Worm Bin/u }));
    const sheet = screen.getByRole('dialog', { name: "“Worm Bin” doesn't exist yet" });
    await userEvent.click(
      within(sheet).getByRole('button', { name: 'Create as Note (permanent)' }),
    );
    await t.created();
    const view = await editorView();
    expect(view.state.doc.toString()).toMatch(/#\+title: Worm Bin\n/u);
    const id = decodeURIComponent(window.location.hash.replace(/^#\/note\//u, ''));
    expect(fileOnRemote(source)).toBe(
      before.replace('[[roam:Worm Bin]]', `[[id:${id}][Worm Bin]]`),
    );
    const log = execFileSync('git', ['-C', fx.remote.bare, 'log', '--format=%s', `${head}..main`], {
      encoding: 'utf8',
    });
    expect(log.trim().split('\n')).toEqual([
      expect.stringMatching(/^#pocket: CREATE worm_bin\.org, compost_basics\.org - /u),
    ]);
    // Back: the source note shows the link as a real one now.
    await userEvent.click(screen.getByRole('button', { name: /^Back to /u }));
    await screen.findByRole('heading', { level: 1, name: 'Compost basics' });
    await waitFor(() =>
      expect(
        within(document.getElementById('main')!)
          .getByRole('link', { name: 'Worm Bin' })
          .getAttribute('href'),
      ).toBe(`#/note/${encodeURIComponent(id)}`),
    );
  });

  it('the same roam link twice: only the tapped one becomes an id link', async () => {
    const path = 'permanent/twice_linked.org';
    const text = [
      ':PROPERTIES:',
      ':ID:       twice-linked-1',
      ':END:',
      '#+title: Twice Linked',
      '',
      'First [[roam:Rain Barrel]] mention.',
      '',
      'Second [[roam:Rain Barrel]] mention.',
      '',
    ].join('\n');
    await fx.remote.emacs.commit(path, text);
    await fx.app.inject({ method: 'POST', url: '/api/sync' });
    const t = tracked();
    await openApp('#/note/twice-linked-1', t.api);
    const links = await screen.findAllByRole('button', { name: /Rain Barrel/u });
    expect(links).toHaveLength(2);
    await userEvent.click(links[1]!);
    await userEvent.click(screen.getByRole('button', { name: 'Create as Note (permanent)' }));
    await t.created();
    await editorView();
    const id = decodeURIComponent(window.location.hash.replace(/^#\/note\//u, ''));
    expect(fileOnRemote(path)).toBe(
      text.replace('Second [[roam:Rain Barrel]]', `Second [[id:${id}][Rain Barrel]]`),
    );
  });
});

describe('the index rebuild after a create fails once (review W, round 6)', () => {
  it('the new note still opens in Edit with its text', async () => {
    const { ServedIndex } = await import('../../api/src/notes');
    const real = ServedIndex.prototype.rebuild;
    // Armed by the push: the first rebuild after it throws.
    let armed = false;
    const hooks = (fx.repo as unknown as { hooks: { beforePush?: () => Promise<void> } }).hooks;
    hooks.beforePush = async () => {
      armed = true;
    };
    let thrown = false;
    const spy = vi.spyOn(ServedIndex.prototype, 'rebuild').mockImplementation(function (
      this: InstanceType<typeof ServedIndex>,
      ...a: Parameters<typeof real>
    ) {
      if (!thrown && armed) {
        thrown = true;
        throw new Error('disk error (test)');
      }
      return real.apply(this, a);
    });
    try {
      const t = tracked();
      await openApp('#/new/note?title=Sample+Pea+Netting', t.api);
      await userEvent.click(screen.getByRole('button', { name: 'Create note' }));
      await t.created();
      const view = await editorView();
      expect(thrown).toBe(true);
      expect(view.state.doc.toString()).toBe(fileOnRemote('permanent/sample_pea_netting.org'));
    } finally {
      spy.mockRestore();
      delete hooks.beforePush;
    }
  });
});

describe('Q92: a note read while the server restarts', () => {
  it('says "The server is restarting. Try again in a moment." with Retry, and no detail line', async () => {
    const id = (await fx.api.getIndex()).nodes.find((n) => n.level === 0)!.id;
    const api: NotesApi = {
      ...fx.api,
      getNote: () => Promise.reject(new ApiError(503, 'GET failed with 503', 'restarting')),
    };
    await openApp(`#/note/${id}`, api);
    expect(await screen.findByText(SERVER_RESTARTING)).toBeTruthy();
    expect(SERVER_RESTARTING).toBe('The server is restarting. Try again in a moment.');
    expect(NOTE_CREATED_RECONNECTING).toBe('Note created. Reconnecting to the server…');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText('Check the connection and try again.')).toBeNull();
  });
});

describe('the server restarts right after a create (review round 7)', () => {
  // The server answers 201, then every request 503 restarting until it is
  // back (or, through a proxy, no answer at all): stood in for on the client.
  for (const [name, title, fail] of [
    ['503 restarting', 'Bean Poles', () => new ApiError(503, 'GET failed with 503', 'restarting')],
    ['no answer (network error)', 'Pea Sticks', () => new TypeError('Failed to fetch')],
  ] as const) {
    it(`${name}: one sentence that the note was created, never an editor on missing text; Retry opens it in Edit`, async () => {
      let down = true;
      const base = tracked();
      const api: NotesApi = {
        ...base.api,
        getNote: (id, signal) => (down ? Promise.reject(fail()) : base.api.getNote(id, signal)),
      };
      try {
        await openApp(`#/new/note?title=Sample+${title.replace(' ', '+')}`, api);
        await userEvent.click(screen.getByRole('button', { name: 'Create note' }));
        await base.created();
        expect(await screen.findByText(NOTE_CREATED_RECONNECTING)).toBeTruthy();
        // Q92 (Mason, 2026-12-16): that one sentence and Retry, no detail line.
        expect(screen.queryByText('Check the connection and try again.')).toBeNull();
        expect(screen.queryByText('You are offline.')).toBeNull();
        expect(screen.queryByRole('textbox', { name: 'Note text' })).toBeNull();
        down = false;
        await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
        const view = await editorView();
        expect(view.state.doc.toString()).toBe(
          fileOnRemote(`permanent/sample_${title.toLowerCase().replace(' ', '_')}.org`),
        );
      } finally {
        cleanup();
        await fx.settled();
      }
    });
  }
});
