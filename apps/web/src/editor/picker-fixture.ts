/** Invented index nodes for the link picker tests (no real notes). */
import type { IndexNode } from '../api/client';

const node = (
  id: string,
  title: string,
  type: IndexNode['type'],
  file: string,
  extra: Partial<IndexNode> = {},
): IndexNode => ({
  id,
  title,
  aliases: [],
  file,
  level: 0,
  olp: null,
  tags: [],
  type,
  ...extra,
});

export const PICKER_NODES: IndexNode[] = [
  node('n-moc', 'Kitchen Garden (MOC)', 'moc', 'maps/kitchen_garden.org', { tags: ['moc'] }),
  node('n-moc2', 'Pantry Shelf (MOC)', 'moc', 'maps/pantry_shelf.org', { tags: ['moc'] }),
  node('n-sample', 'Sample Note', 'note', 'permanent/sample_note.org', { aliases: ['SN'] }),
  node('n-soil', 'Soil testing', 'note', 'permanent/soil_testing.org'),
  node('n-person', 'Robin Placeholder', 'person', 'people/robin_placeholder.org', {
    aliases: ['Robin P.'],
  }),
  node('n-book', 'A Field Guide to Weeds', 'literature', 'literature/weeds.org'),
  node('2026-12-09', 'December, 09 2026 (Wed)', 'journal', 'journal/2026-12-09.org'),
  node('2026-12-14', 'December, 14 2026 (Mon)', 'journal', 'journal/2026-12-14.org'),
  node('n-head', 'Watering schedule', 'note', 'permanent/soil_testing.org', {
    level: 1,
    olp: [],
  }),
  // The edited note itself and one of its headings (decision 57).
  node('n-edit', 'Raised bed notes', 'note', 'permanent/raised_bed_notes.org'),
  node('n-edit-head', 'Raised bed sizes', 'note', 'permanent/raised_bed_notes.org', {
    level: 1,
    olp: [],
  }),
];

/** The edited note's text: a parent MOC, a link to another note, CRLF line ends. */
export const EDITED_TEXT = [
  ':PROPERTIES:',
  ':ID:       n-edit',
  ':END:',
  '#+title: Raised bed notes',
  '#+parent: [[id:n-moc][Kitchen Garden (MOC)]]',
  '',
  'Compare with [[id:n-soil][Soil testing]] and [[id:n-head][the schedule]].',
  '',
].join('\r\n');

/** 2026-12-15, mid-morning device-local: yesterday is 2026-12-14. */
export const NOW = new Date(2026, 11, 15, 9, 30);
