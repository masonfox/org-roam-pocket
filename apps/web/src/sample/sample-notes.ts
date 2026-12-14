import type { NoteType } from '@org-roam-pocket/org';

/**
 * Invented sample content for the shell and the story page until the screens
 * read the API (batches 4, 5 and 9). Generic on purpose: this is a public repo
 * and no real note titles may appear here.
 */
export interface SampleNote {
  key: string;
  title: string;
  type: NoteType;
  detail?: string;
}

export const SAMPLE_RECENT: SampleNote[] = [
  { key: 'a', title: 'Sample note one', type: 'note', detail: 'permanent/sample_note_one.org' },
  { key: 'b', title: 'Garden planning (MOC)', type: 'moc', detail: '12 notes' },
  {
    key: 'c',
    title: 'Bread baking basics',
    type: 'note',
    detail: 'permanent/bread_baking_basics.org',
  },
  {
    key: 'd',
    title: 'A Sample Novel',
    type: 'literature',
    detail: 'literature/a_sample_novel.org',
  },
  { key: 'e', title: 'Pat Example', type: 'person', detail: 'people/pat_example.org' },
];

export const SAMPLE_BACKLINKS = [
  {
    key: 'j1',
    title: 'December, 07 2026 (Mon)',
    type: 'journal' as const,
    snippet: 'Started reading about Sample note one and sketched the next steps.',
  },
  { key: 'n1', title: 'Weekend reading list', type: 'note' as const },
  { key: 'm1', title: 'Kitchen experiments (MOC)', type: 'moc' as const },
];
