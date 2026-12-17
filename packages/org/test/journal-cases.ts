/**
 * The journal golden cases (task 9.1): invented text only. Each case turns
 * `fixtures/journal/before/journal/<day>.org` (or nothing, for a new day)
 * into `fixtures/journal/notes/journal/<day>.org`. The `notes/` directory is
 * indexed by the Emacs oracle in `npm run conformance`. Mason compares the
 * results with what org-capture writes into his journal (human check).
 */
import type { TopicEntry, TopicTarget } from '../src/journal';

export type JournalStep =
  { kind: 'topic'; entry: TopicEntry } | { kind: 'under'; target: TopicTarget; text: string };

export interface JournalCase {
  day: string;
  /** What the case shows. */
  shows: string;
  /** False: a new day (no file before). */
  before: boolean;
  steps: readonly JournalStep[];
  /** The file's ID afterwards. */
  id: string;
}

export const JOURNAL_CASES: readonly JournalCase[] = [
  {
    day: '2026-12-05',
    shows: 'a new day with a single-digit day of the month: title `December, 05 2026 (Sat)`',
    before: false,
    steps: [
      {
        kind: 'topic',
        entry: { heading: 'Seed order', body: 'Two kinds of broad bean.\nOne of sweet pea.' },
      },
    ],
    id: '2026-12-05',
  },
  {
    day: '2026-11-21',
    shows: 'a topic appended to a day ending in blank lines (kept)',
    before: true,
    steps: [{ kind: 'topic', entry: { heading: 'Evening', body: 'Read by the stove.' } }],
    id: '2026-11-21',
  },
  {
    day: '2026-11-22',
    shows: 'a topic appended to a day with no final line break (one is added first)',
    before: true,
    steps: [{ kind: 'topic', entry: { heading: 'Market' } }],
    id: '2026-11-22',
  },
  {
    day: '2026-11-23',
    shows:
      'subtopics ("Add under", Mason 2026-12-16): `*** Chard` under the level-2 `** Bed two`; `** Frost cloth` under a topic with children, after its last descendant; `** Whetstone` under a topic with body text and no children; `**** Netting` under the level-3 `*** Chard` (a plus on any heading). First typed line the heading, further lines its body',
    before: true,
    steps: [
      {
        kind: 'under',
        target: { ordinal: 2, line: '** Bed two' },
        text: 'Chard\nCovered at four.',
      },
      {
        kind: 'under',
        target: { ordinal: 0, line: '* Allotment :garden:' },
        text: 'Frost cloth\nOver everything at dusk.',
      },
      { kind: 'under', target: { ordinal: 5, line: '* Kitchen' }, text: 'Whetstone' },
      // A plus on a level-3 heading (Mason, 2026-12-16): `**** ` at the end of its subtree.
      {
        kind: 'under',
        target: { ordinal: 3, line: '*** Chard' },
        text: 'Netting\nPegged at the corners.',
      },
    ],
    id: '2026-11-23',
  },
  {
    day: '2026-11-24',
    shows: 'a CRLF day: a subtopic under the first topic and a new topic, both with CRLF',
    before: true,
    steps: [
      {
        kind: 'under',
        target: { ordinal: 0, line: '* Bread' },
        text: 'Second loaf\nBetter crumb.',
      },
      { kind: 'topic', entry: { heading: 'Letters', body: 'Wrote to Pat Sample.' } },
    ],
    id: '2026-11-24',
  },
  {
    day: '2026-11-25',
    shows: 'a day whose ID is a UUID: a topic appended, the ID and every other byte kept',
    before: true,
    steps: [{ kind: 'topic', entry: { heading: 'Pond', body: 'Ice on the edges.' } }],
    id: `cccccccc-0000-4000-8000-${'000000000091'}`,
  },
];
