/** @vitest-environment jsdom */
/**
 * "Create note “q”" from the link picker on every journal writing surface: the
 * section field, Add under (Today's subtopic composer and the note view's
 * field) and Quick Add. The New note sheet opens over the field and the link
 * lands at the cursor. Real layout is in e2e/picker-create.spec.ts.
 */
import { EditorView } from '@codemirror/view';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CreateRequest,
  CreateResult,
  IndexNode,
  IndexSnapshot,
  NoteResponse,
  NotesApi,
} from '../api/client';
import { parentIsOpen } from '../create/CreateFlow';
import { CREATE_ONE_AT_A_TIME } from '../create/useCreateNote';
import { CREATE_NEEDS_CONNECTION } from '../editor/create-note';
import { defaultStorage, readDraft } from '../editor/drafts';
import { buildLookup } from '../read/lookup';
import { NoteScreen } from '../read/NoteScreen';
import type { ClaimStatus } from '../sync/status-owner';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { TodayScreen } from './TodayScreen';

const DAY = '2026-12-20';
const TEXT = '* Frost\n* Beds\n';
const WAIT = { timeout: 4000 };

const node = (over: Partial<IndexNode>): IndexNode => ({
  id: 'x',
  title: 'X',
  aliases: [],
  file: 'x.org',
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
  ...over,
});
/** The day is tagged `moc` here so the parent picker offers it. */
const DAY_NODE = node({
  id: 'day-a',
  title: 'Day A',
  file: `journal/${DAY}.org`,
  tags: ['moc'],
  type: 'journal',
});
const MAP = node({ id: 'map', title: 'Garden map', file: 'map.org', tags: ['moc'], type: 'moc' });
const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '',
  nodes: [DAY_NODE, MAP],
  links: [],
  root: null,
};

let coarse: boolean;
let restoreDialog: () => void;

beforeAll(() => {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect() as DOMRect;
});
beforeEach(() => {
  localStorage.clear();
  coarse = false;
  const vv = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  window.matchMedia = ((query: string) => ({
    matches: query.includes('coarse') && coarse,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const CREATED: CreateResult = {
  kind: 'created',
  id: 'new-id',
  title: 'Mulch',
  path: 'permanent/mulch.org',
  rev: 'r2',
};
const LINK = '[[id:new-id][Mulch]]';

function fakeApi(answer: () => Promise<CreateResult> = () => Promise.resolve(CREATED)) {
  const created: CreateRequest[] = [];
  const note: NoteResponse = { ...DAY_NODE, rev: 'r1', text: TEXT, backlinks: [] };
  const api: NotesApi = {
    getIndex: () => Promise.resolve(INDEX),
    search: () => Promise.reject(new Error('unused')),
    createNote: (body) => {
      created.push(body);
      return answer();
    },
    getNote: () => Promise.resolve(note),
    saveNote: () => Promise.reject(new Error('unused')),
  };
  return { api, created };
}

function renderToday(api: NotesApi, claimStatus?: ClaimStatus) {
  render(
    <TodayScreen
      api={api}
      date={DAY}
      clock={() => new Date(`${DAY}T12:00:00`)}
      index={INDEX}
      lookup={buildLookup(INDEX)}
      indexError={false}
      onRetryIndex={() => undefined}
      onOpen={() => undefined}
      onDay={() => undefined}
      {...(claimStatus ? { claimStatus } : {})}
    />,
  );
}

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const newNote = () => screen.queryByRole('dialog', { name: 'New note' });
const picker = () => screen.queryByRole('dialog', { name: 'Insert link' });

function setOnline(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

/** The toolbar's Link button, a title with no match, then "Create note". */
async function askToCreate(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: /^Insert link/u }, WAIT));
  await user.type(await screen.findByRole('combobox'), 'Mulch');
  await user.click(button('Create note “Mulch”'));
  return await screen.findByRole('dialog', { name: 'New note' }, WAIT);
}

/** From the template cards to the finished create. */
async function createIt(user: UserEvent, sheet: HTMLElement) {
  await user.click(sheet.querySelector<HTMLElement>('[data-template-card="note"]')!);
  expect((within(sheet).getByRole('textbox', { name: 'Title' }) as HTMLInputElement).value).toBe(
    'Mulch',
  );
  await user.click(within(sheet).getByRole('button', { name: 'Create note' }));
}

async function sectionField(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'Edit “Frost”' }, WAIT));
  const content = await screen.findByRole('textbox', { name: 'Edit “Frost”' }, WAIT);
  const view = EditorView.findFromDOM(content)!;
  act(() => {
    view.dispatch({
      changes: { from: view.state.doc.length, insert: ' see  end' },
      userEvent: 'input.type',
    });
    view.dispatch({ selection: { anchor: '* Frost see '.length } });
  });
  return { content, view };
}

const typeAfter = (view: EditorView, text: string) =>
  act(() => {
    const at = view.state.selection.main.head;
    view.dispatch({
      changes: { from: at, insert: text },
      selection: { anchor: at + text.length },
      userEvent: 'input.type',
    });
  });

describe('Today section field', () => {
  it('creates the note and links it at the cursor; the field keeps its text and draft', async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    renderToday(api);
    const { content, view } = await sectionField(user);
    await waitFor(() => expect(readDraft(defaultStorage(), 'day-a')).not.toBeNull(), WAIT);
    const draft = readDraft(defaultStorage(), 'day-a')!.text;
    const sheet = await askToCreate(user);
    expect(view.state.doc.toString()).toBe('* Frost see  end');
    expect(readDraft(defaultStorage(), 'day-a')!.text).toBe(draft);
    await createIt(user, sheet);
    await waitFor(() => expect(view.state.doc.toString()).toBe(`* Frost see ${LINK} end`), WAIT);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ kind: 'note', title: 'Mulch' });
    expect(newNote()).toBeNull();
    expect(picker()).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(content));
    typeAfter(view, '!');
    expect(view.state.doc.toString()).toBe(`* Frost see ${LINK}! end`);
  });

  it('Cancel inserts nothing and leaves the picker', async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    renderToday(api);
    const { view } = await sectionField(user);
    const sheet = await askToCreate(user);
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(newNote()).toBeNull();
    expect(picker()).not.toBeNull();
    expect(created).toHaveLength(0);
    expect(view.state.doc.toString()).toBe('* Frost see  end');
    // Focus stays in the picker.
    await waitFor(() => expect(picker()!.contains(document.activeElement)).toBe(true));
    // Still usable: the row opens the sheet again.
    await user.click(button('Create note “Mulch”'));
    expect(newNote()).not.toBeNull();
  });

  it("Escape on the sheet (its dialog's cancel) closes the sheet only", async () => {
    const user = userEvent.setup();
    const { api } = fakeApi();
    renderToday(api);
    await sectionField(user);
    const sheet = await askToCreate(user);
    act(() => {
      sheet.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(newNote()).toBeNull();
    expect(picker()).not.toBeNull();
    expect(screen.getByRole('textbox', { name: 'Edit “Frost”' })).toBeTruthy();
  });

  it('a duplicate title links the existing note', async () => {
    const user = userEvent.setup();
    const { api } = fakeApi(() =>
      Promise.resolve({
        kind: 'exists',
        path: 'permanent/mulch.org',
        existing: { id: 'old-id', title: 'Mulch', path: 'permanent/mulch.org' },
      }),
    );
    renderToday(api);
    const { view } = await sectionField(user);
    const sheet = await askToCreate(user);
    await createIt(user, sheet);
    await user.click(await within(sheet).findByRole('button', { name: 'Link to “Mulch”' }));
    await waitFor(
      () => expect(view.state.doc.toString()).toBe('* Frost see [[id:old-id][Mulch]] end'),
      WAIT,
    );
    expect(newNote()).toBeNull();
  });

  it('dropping offline keeps the sheet; back online the link still lands', async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    renderToday(api);
    const { view } = await sectionField(user);
    const sheet = await askToCreate(user);
    await user.click(sheet.querySelector<HTMLElement>('[data-template-card="note"]')!);
    setOnline(false);
    expect(newNote()).not.toBeNull();
    expect(within(sheet).getByText(CREATE_NEEDS_CONNECTION)).toBeTruthy();
    const create = within(sheet).getByRole('button', { name: 'Create note' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(created).toHaveLength(0);
    setOnline(true);
    await user.click(create);
    await waitFor(() => expect(view.state.doc.toString()).toBe(`* Frost see ${LINK} end`), WAIT);
  });

  it('closing the sheet while offline closes the picker too (it is online-only)', async () => {
    const user = userEvent.setup();
    const { api } = fakeApi();
    renderToday(api);
    await sectionField(user);
    const sheet = await askToCreate(user);
    setOnline(false);
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(picker()).toBeNull();
  });

  it('respects the one-create-at-a-time claim', async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    renderToday(api, () => null);
    await sectionField(user);
    const sheet = await askToCreate(user);
    await createIt(user, sheet);
    expect(await within(sheet).findByText(CREATE_ONE_AT_A_TIME)).toBeTruthy();
    expect(created).toHaveLength(0);
  });

  it('refuses the open day as the parent, and accepts another map', async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    renderToday(api);
    await sectionField(user);
    const sheet = await askToCreate(user);
    await user.click(sheet.querySelector<HTMLElement>('[data-template-card="note"]')!);
    const choose = async (title: string) => {
      await user.click(sheet.querySelector<HTMLElement>('[data-parent-row]')!);
      const moc = await screen.findByRole('dialog', { name: 'Link to MOC' }, WAIT);
      await user.click(await within(moc).findByRole('option', { name: new RegExp(title, 'u') }));
    };
    await choose('Day A');
    expect(within(sheet).getByRole('alert').textContent).toBe(parentIsOpen('Day A'));
    expect(sheet.querySelector('[data-parent-none]')).not.toBeNull();
    await choose('Garden map');
    expect(within(sheet).queryByRole('alert')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: 'Create note' }));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.parent).toEqual({ mocId: 'map' });
  });

  it('full screen on a phone: the sheet opens over the field and the link lands', async () => {
    coarse = true;
    const user = userEvent.setup();
    const { api } = fakeApi();
    renderToday(api);
    const { view } = await sectionField(user);
    await user.click(button('Full screen'));
    const full = screen.getByRole('dialog', { name: 'Edit “Frost”' });
    const sheet = await askToCreate(user);
    // Outside the column, so nothing in it (bar, header) is over the sheet.
    expect(full.contains(sheet)).toBe(false);
    await createIt(user, sheet);
    await waitFor(() => expect(view.state.doc.toString()).toBe(`* Frost see ${LINK} end`), WAIT);
    expect(screen.getByRole('dialog', { name: 'Edit “Frost”' })).toBe(full);
  });
});

/** Puts the caret in the middle of a composer's text and creates from its picker. */
async function createInComposer(user: UserEvent, field: HTMLTextAreaElement) {
  await user.type(field, 'see  end');
  field.setSelectionRange(4, 4);
  const sheet = await askToCreate(user);
  expect(field.value).toBe('see  end');
  await createIt(user, sheet);
  await waitFor(() => expect(field.value).toBe(`see ${LINK} end`), WAIT);
  await waitFor(() => expect(document.activeElement).toBe(field));
  expect(field.selectionStart).toBe(`see ${LINK}`.length);
  await user.keyboard('!');
  expect(field.value).toBe(`see ${LINK}! end`);
}

describe('Quick Add on a phone', () => {
  const open = async (user: UserEvent, claimStatus?: ClaimStatus) => {
    coarse = true;
    const fake = fakeApi();
    renderToday(fake.api, claimStatus);
    await user.click(await screen.findByRole('button', { name: 'Add to today' }, WAIT));
    await screen.findByRole('toolbar', { name: 'Formatting' }, WAIT);
    const field = screen.getByRole('textbox', { name: /^New topic for/u }) as HTMLTextAreaElement;
    return { field, created: fake.created };
  };

  it('in place', async () => {
    const user = userEvent.setup();
    await createInComposer(user, (await open(user)).field);
  });

  it('full screen', async () => {
    const user = userEvent.setup();
    const { field } = await open(user);
    await user.click(button('Full screen'));
    await createInComposer(user, field);
    expect(document.querySelector('[data-quick-add]')!.getAttribute('data-quick-add')).toBe('full');
  });

  it('dropping offline keeps the sheet and the text; back online the link lands', async () => {
    const user = userEvent.setup();
    const { field } = await open(user);
    await user.type(field, 'see ');
    const sheet = await askToCreate(user);
    await user.click(sheet.querySelector<HTMLElement>('[data-template-card="note"]')!);
    setOnline(false);
    expect(within(sheet).getByText(CREATE_NEEDS_CONNECTION)).toBeTruthy();
    expect(field.value).toBe('see ');
    setOnline(true);
    await user.click(within(sheet).getByRole('button', { name: 'Create note' }));
    await waitFor(() => expect(field.value).toBe(`see ${LINK}`), WAIT);
  });

  it('respects the one-create-at-a-time claim', async () => {
    const user = userEvent.setup();
    const { created } = await open(user, () => null);
    const sheet = await askToCreate(user);
    await createIt(user, sheet);
    expect(await within(sheet).findByText(CREATE_ONE_AT_A_TIME)).toBeTruthy();
    expect(created).toHaveLength(0);
  });

  it('refuses the day being written to as the parent', async () => {
    const user = userEvent.setup();
    await open(user);
    const sheet = await askToCreate(user);
    await user.click(sheet.querySelector<HTMLElement>('[data-template-card="note"]')!);
    await user.click(sheet.querySelector<HTMLElement>('[data-parent-row]')!);
    const moc = await screen.findByRole('dialog', { name: 'Link to MOC' }, WAIT);
    await user.click(await within(moc).findByRole('option', { name: /Day A/u }));
    expect(within(sheet).getByRole('alert').textContent).toBe(parentIsOpen('Day A'));
    expect(sheet.querySelector('[data-parent-none]')).not.toBeNull();
  });
});

describe('Add under', () => {
  const openUnder = async (user: UserEvent) => {
    coarse = true;
    const { api } = fakeApi();
    renderToday(api);
    await user.click(await screen.findByRole('button', { name: 'More actions for “Frost”' }, WAIT));
    await user.click(await screen.findByRole('button', { name: 'Add under' }));
    await screen.findByRole('toolbar', { name: 'Formatting' }, WAIT);
    return screen.getByRole('textbox', {
      name: 'New subtopic under Frost',
    }) as HTMLTextAreaElement;
  };

  it("Today's subtopic composer, in place", async () => {
    const user = userEvent.setup();
    await createInComposer(user, await openUnder(user));
  });

  it("Today's subtopic composer, full screen", async () => {
    const user = userEvent.setup();
    const field = await openUnder(user);
    await user.click(button('Full screen'));
    await createInComposer(user, field);
  });

  it("the note view's field", async () => {
    const user = userEvent.setup();
    const { api, created } = fakeApi();
    render(
      <NoteScreen
        id="day-a"
        api={api}
        lookup={buildLookup(INDEX)}
        onOpen={() => undefined}
        index={INDEX}
      />,
    );
    await user.click(await screen.findByRole('button', { name: 'More actions for “Frost”' }, WAIT));
    fireEvent.click(await screen.findByRole('button', { name: 'Add under' }));
    const content = await screen.findByRole('textbox', { name: 'Add under Frost' }, WAIT);
    const view = EditorView.findFromDOM(content)!;
    typeAfter(view, '** see ');
    const sheet = await askToCreate(user);
    await createIt(user, sheet);
    await waitFor(() => expect(view.state.doc.toString()).toContain(`see ${LINK}`), WAIT);
    expect(created).toHaveLength(1);
    await waitFor(() => expect(document.activeElement).toBe(content));
  });
});
