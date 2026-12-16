/**
 * Shared test note for the note screen component tests (not a test file).
 */
import { screen } from '@testing-library/react';
import type { NoteResponse, NotesApi } from '../api/client';
import { buildLookup } from './lookup';
import { NoteScreen } from './NoteScreen';
import { renderWithQuery as render } from '../test-utils';

export const TEXT = [
  ':PROPERTIES:',
  ':ID:       note-1',
  ':END:',
  '#+title: Sample Pond',
  '#+created: [2026-12-01 Tue 09:00]',
  '',
  'See [[roam:Frog Spawn]] and [[id:nowhere][a lost note]].',
  '',
  '* Plants',
  '** Marginal',
  '* Wildlife',
].join('\n');

export const NOTE: NoteResponse = {
  id: 'note-1',
  title: 'Sample Pond',
  aliases: [],
  file: 'permanent/sample_pond.org',
  level: 0,
  olp: null,
  tags: [],
  type: 'note',
  rev: 'r1',
  text: TEXT,
  backlinks: [
    {
      sourceId: 'j-1',
      sourceTitle: 'December, 02 2026 (Wed)',
      sourceType: 'journal',
      snippet: 'Dug the Sample Pond.',
    },
  ],
};

export const lookup = buildLookup({ nodes: [NOTE] });
export const api = (note: NoteResponse | Error): NotesApi => ({
  getIndex: () => Promise.reject(new Error('unused')),
  getNote: () => (note instanceof Error ? Promise.reject(note) : Promise.resolve(note)),
  search: () => Promise.reject(new Error('unused')),
  createNote: () => Promise.reject(new Error('unused')),
  saveNote: () => Promise.reject(new Error('unused')),
});

export async function renderNote(note: NoteResponse | Error = NOTE) {
  render(<NoteScreen id="note-1" api={api(note)} lookup={lookup} onOpen={() => undefined} />);
  if (!(note instanceof Error))
    await screen.findByRole('heading', { level: 1, name: 'Sample Pond' });
}
