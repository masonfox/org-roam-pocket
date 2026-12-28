/** @vitest-environment jsdom */
/**
 * Scroll position on return in `TodayScreen` (design.md decision 6,
 * session-preview spec "Scroll position on return"). Task 7.1.
 */
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type IndexNode,
  type IndexSnapshot,
  type NoteResponse,
  type NotesApi,
} from '../api/client';
import { createQueryClient } from '../api/queries';
import { PreviewMemory, dayViewKey } from '../api/preview-memory';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill } from '../test-utils';
import { TodayScreen, type TodayScreenProps } from './TodayScreen';
import type { Clock } from './clock';

let restoreDialog: () => void;
beforeEach(() => {
  localStorage.clear();
  restoreDialog = installDialogPolyfill();
});
afterEach(() => {
  cleanup();
  restoreDialog();
  vi.restoreAllMocks();
});

const DAY_A = '2026-12-20';
const NODE_A: IndexNode = {
  id: 'day-a',
  title: 'Day A',
  aliases: [],
  file: `journal/${DAY_A}.org`,
  level: 0,
  olp: null,
  tags: [],
  type: 'journal',
};
const NOTE_A: NoteResponse = {
  ...NODE_A,
  rev: 'ra1',
  text: '* Frost\n* Beds\n* Seeds\n',
  backlinks: [],
};
const INDEX: IndexSnapshot = {
  rev: 'r1',
  builtAt: '',
  nodes: [NODE_A],
  links: [],
  root: null,
};
const clock: Clock = () => new Date(`${DAY_A}T12:00:00`);

function memoryWith(
  key: string,
  note: NoteResponse,
  scroll: { anchor: string | null; offset: number } | null,
): PreviewMemory<NoteResponse> {
  const memory = new PreviewMemory<NoteResponse>();
  memory.offer(key, note, memory.currentGeneration());
  memory.leave(key, scroll);
  return memory;
}

function heldApi(): NotesApi {
  return {
    getIndex: () => Promise.reject(new Error('unused')),
    getNote: () => new Promise(() => undefined), // never resolves: the preview alone is shown
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    saveNote: () => Promise.reject(new Error('unused')),
  };
}

function renderToday(over: Partial<TodayScreenProps> & { api: NotesApi }) {
  const client = createQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <TodayScreen
        date={DAY_A}
        clock={clock}
        index={INDEX}
        indexError={false}
        lookup={buildLookup(INDEX)}
        onOpen={() => undefined}
        onDay={() => undefined}
        onRetryIndex={() => undefined}
        {...over}
      />
    </QueryClientProvider>,
  );
}

describe('TodayScreen restores scroll on return (7.1)', () => {
  it('scrolls to the stored heading offset once the preview is shown', async () => {
    // Learn the real anchor id OrgView gave "Seeds" with a throwaway render.
    const probe = new PreviewMemory<NoteResponse>();
    probe.offer(dayViewKey(DAY_A), NOTE_A, probe.currentGeneration());
    probe.leave(dayViewKey(DAY_A), null);
    renderToday({ api: heldApi(), previewMemory: probe });
    const h = await screen.findByRole('heading', { level: 2, name: 'Seeds' });
    const anchor = h.id;
    cleanup();

    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A, { anchor, offset: -7 });
    renderToday({ api: heldApi(), previewMemory: memory });
    await screen.findByRole('heading', { level: 2, name: 'Seeds' });
    expect(scrollTo).toHaveBeenCalled();
  });

  it('raw scrollY when nothing was above the viewport top when leaving', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A, { anchor: null, offset: 200 });
    renderToday({ api: heldApi(), previewMemory: memory });
    await screen.findByText('Frost');
    expect(scrollTo).toHaveBeenCalledWith(0, 200);
  });

  it("the New tab's add-a-topic focus takes precedence: no restore scroll call", async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    const memory = memoryWith(dayViewKey(DAY_A), NOTE_A, { anchor: null, offset: 200 });
    renderToday({ api: heldApi(), previewMemory: memory, addOnOpen: true });
    await screen.findByText('Frost');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('leaves nothing to restore when there was no stored scroll', async () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as typeof window.scrollTo;
    renderToday({ api: { ...heldApi(), getNote: () => Promise.resolve(NOTE_A) } });
    await screen.findByText('Frost');
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
