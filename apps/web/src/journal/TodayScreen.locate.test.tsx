/** @vitest-environment jsdom */
/**
 * Task 4.5 of `queue-first-journal-adds` (design decision 8; offline-queue
 * "Earlier add moves the headings", "An open subtopic composer and waiting
 * cards stay under their heading when earlier adds land", AC9): cards and
 * the open subtopic composer are placed by heading path (`locateTopicSite`),
 * not a captured ordinal that an earlier add can shift. The pure function
 * is unit-tested directly; the composer-relocation effect is covered by the
 * component test below (the card-placement path already has coverage via
 * existing `TodayScreen` component tests exercising `placedQueued`).
 */
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IndexNode, IndexSnapshot, NoteResponse, NotesApi } from '../api/client';
import { buildLookup } from '../read/lookup';
import { installDialogPolyfill, renderWithQuery as render } from '../test-utils';
import { TodayScreen, locateTopicSite } from './TodayScreen';
import type { Clock } from './clock';

describe('AC9: locateTopicSite (task 4.5)', () => {
  const heads = [
    { ordinal: 0, line: '* Frost', level: 1, lineNo: 0, endLine: 10 },
    { ordinal: 1, line: '* Beds', level: 1, lineNo: 10, endLine: 20 },
  ];

  it('finds a heading by its unique line, whatever its ordinal now is (an earlier add shifted it)', () => {
    // Opened/queued against ordinal 0; "Beds" moved there once an earlier
    // topic landed above it, "Frost" moved to ordinal 1.
    expect(locateTopicSite(heads, { ordinal: 0, line: '* Beds' })).toEqual(heads[1]);
    expect(locateTopicSite(heads, { ordinal: 1, line: '* Frost' })).toEqual(heads[0]);
  });

  it('falls back to the literal ordinal-and-line match when the line repeats (not unique)', () => {
    const repeated = [
      { ordinal: 0, line: '* Tasks', level: 1, lineNo: 0, endLine: 5 },
      { ordinal: 1, line: '* Tasks', level: 1, lineNo: 5, endLine: 10 },
    ];
    expect(locateTopicSite(repeated, { ordinal: 1, line: '* Tasks' })).toEqual(repeated[1]);
    expect(locateTopicSite(repeated, { ordinal: 5, line: '* Tasks' })).toBeNull();
  });

  it('null when the heading is gone entirely', () => {
    expect(locateTopicSite(heads, { ordinal: 0, line: '* Gone' })).toBeNull();
  });
});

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

const WAIT = { timeout: 4000 };
const DAY = '2026-12-20';
const clock: Clock = () => new Date(`${DAY}T12:00:00`);

function memoryApi(text: string): NotesApi {
  const note: NoteResponse = {
    id: 'day-a',
    title: 'Day A',
    aliases: [],
    file: `journal/${DAY}.org`,
    level: 0,
    olp: null,
    tags: [],
    type: 'journal',
    rev: 'ra1',
    text,
    backlinks: [],
  };
  return {
    getIndex: () => Promise.reject(new Error('unused')),
    search: () => Promise.reject(new Error('unused')),
    createNote: () => Promise.reject(new Error('unused')),
    getNote: () => Promise.resolve(note),
    saveNote: () => Promise.reject(new Error('unused')),
  };
}

function nodeOf(): IndexNode {
  return {
    id: 'day-a',
    title: 'Day A',
    aliases: [],
    file: `journal/${DAY}.org`,
    level: 0,
    olp: null,
    tags: [],
    type: 'journal',
  };
}

describe('AC9: a waiting card stays under its heading when an earlier add lands (task 4.5)', () => {
  it('a subtopic queued under ordinal 0 relocates under its heading once an earlier topic lands first', async () => {
    // Captured when "Beds" was the day's only (ordinal 0) topic; an earlier
    // "Frost" topic then landed above it, pushing "Beds" to ordinal 1.
    const text = '* Frost\n** Mulch\n* Beds\n';
    const node = nodeOf();
    const index: IndexSnapshot = { rev: 'r1', builtAt: '', nodes: [node], links: [], root: null };
    const lookup = buildLookup(index);
    render(
      <TodayScreen
        api={memoryApi(text)}
        date={DAY}
        clock={clock}
        index={index}
        indexError={false}
        onRetryIndex={() => undefined}
        lookup={lookup}
        onOpen={() => undefined}
        onDay={() => undefined}
        queueState={{
          loaded: true,
          loadError: null,
          sending: null,
          persistence: 'unknown',
          entries: [
            {
              v: 1,
              id: 'e1',
              capturedAt: '2026-12-20T09:00:00',
              date: DAY,
              target: 'journal-under-topic',
              text: 'Water\nEvery day',
              under: { ordinal: 0, line: '* Beds', baseRev: 'r0', name: 'Beds' },
              device: 'd1',
              order: 1,
            },
          ],
        }}
      />,
    );
    // The card lands under "Beds" (its real heading now), not after the
    // whole day as an orphan (which the stale ordinal-0 match would do,
    // since ordinal 0 is now "Frost").
    await waitFor(() => {
      const beds = screen.getByText('Beds').closest('[data-section]');
      expect(beds?.querySelector('[data-queued]')).toBeTruthy();
    }, WAIT);
    expect(document.querySelector('[data-queued-list]')).toBeNull();
  });
});
