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

  it('review round 1, finding 5: a path tells two same-line headings under different parents apart', () => {
    // Two "** Notes" headings, one under "Garden" and one under "Shed".
    const twoNotes = [
      { ordinal: 0, line: '* Garden', level: 1, lineNo: 0, endLine: 4 },
      { ordinal: 1, line: '** Notes', level: 2, lineNo: 1, endLine: 4 },
      { ordinal: 2, line: '* Shed', level: 1, lineNo: 4, endLine: 8 },
      { ordinal: 3, line: '** Notes', level: 2, lineNo: 5, endLine: 8 },
    ];
    // Opened/queued under Shed's Notes (ordinal 3, path ['* Shed']); line
    // alone is not unique, so the old line-with-ordinal-fallback match
    // would go by the stale ordinal — wrong once an earlier add shifts it.
    expect(locateTopicSite(twoNotes, { ordinal: 3, line: '** Notes', path: ['* Shed'] })).toEqual(
      twoNotes[3],
    );
    expect(locateTopicSite(twoNotes, { ordinal: 1, line: '** Notes', path: ['* Garden'] })).toEqual(
      twoNotes[1],
    );
    // An earlier add inserted a new topic before Shed, shifting every
    // ordinal from "* Shed" on; the path still finds the right one.
    const shifted = [
      { ordinal: 0, line: '* Garden', level: 1, lineNo: 0, endLine: 4 },
      { ordinal: 1, line: '** Notes', level: 2, lineNo: 1, endLine: 4 },
      { ordinal: 2, line: '* New topic', level: 1, lineNo: 4, endLine: 5 },
      { ordinal: 3, line: '* Shed', level: 1, lineNo: 5, endLine: 9 },
      { ordinal: 4, line: '** Notes', level: 2, lineNo: 6, endLine: 9 },
    ];
    // The stale target still says ordinal 3 (Shed's Notes was there before
    // the shift) and path ['* Shed']: path wins, lands on the new ordinal 4.
    expect(locateTopicSite(shifted, { ordinal: 3, line: '** Notes', path: ['* Shed'] })).toEqual(
      shifted[4],
    );
  });

  it('a non-unique path falls back to today\u2019s behaviour (design decision 8)', () => {
    // Both "** Notes" sit under a same-named, same-level ancestor: the path
    // itself repeats too, so it cannot disambiguate either.
    const ambiguous = [
      { ordinal: 0, line: '* Garden', level: 1, lineNo: 0, endLine: 4 },
      { ordinal: 1, line: '** Notes', level: 2, lineNo: 1, endLine: 4 },
      { ordinal: 2, line: '* Garden', level: 1, lineNo: 4, endLine: 8 },
      { ordinal: 3, line: '** Notes', level: 2, lineNo: 5, endLine: 8 },
    ];
    expect(
      locateTopicSite(ambiguous, { ordinal: 3, line: '** Notes', path: ['* Garden'] }),
    ).toEqual(ambiguous[3]);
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

  it("review round 1, finding 5: a queued card under one of two same-named '** Notes' stays under the right topic after an earlier add", async () => {
    // "Garden" and "Shed" each have their own "** Notes" child (design 8's
    // documented fall-back case). The card was queued under Shed's Notes
    // (path ['* Shed']); an earlier add then lands a brand new topic
    // between Garden and Shed, shifting every ordinal from Shed on.
    const text = '* Garden\n** Notes\n* New topic\n* Shed\n** Notes\n';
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
              text: 'Fixed the latch',
              // Captured before "New topic" landed: Shed's Notes was then
              // ordinal 2 (Garden=0, Garden's Notes=1, Shed's Notes=2).
              under: {
                ordinal: 2,
                line: '** Notes',
                baseRev: 'r0',
                name: 'Notes',
                path: ['* Shed'],
              },
              device: 'd1',
              order: 1,
            },
          ],
        }}
      />,
    );
    // Lands under Shed's Notes, never Garden's: the stale ordinal 2 is now
    // "New topic", and the line "** Notes" alone repeats, so only the path
    // tells them apart.
    await waitFor(() => {
      const sheds = screen.getAllByText('Shed');
      const section = sheds[0]?.closest('[data-section]');
      const notes = section?.querySelector('[data-section]');
      expect(notes?.querySelector('[data-queued]')).toBeTruthy();
    }, WAIT);
    const gardenSection = screen.getByText('Garden').closest('[data-section]');
    expect(gardenSection?.querySelector('[data-queued]')).toBeNull();
    expect(document.querySelector('[data-queued-list]')).toBeNull();
  });
});
