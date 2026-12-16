/**
 * The golden-file cases for the four templates (task 8.1): invented titles,
 * one fixed time (2026-12-13 10:00, a Sunday) and fixed IDs. The goldens live
 * in `fixtures/templates/notes/<folder>/<slug>.org`; Mason compares them with
 * what his Emacs capture templates write (human check on the PR).
 */
import type { TemplateKind, WallClock } from '../src/templates';

export const GOLDEN_NOW: WallClock = { year: 2026, month: 12, day: 13, hour: 10, minute: 0 };

/** IDs as fixtures (hygiene allows UUID-shaped text only under fixtures/), built here. */
const id = (n: number) => `${'c'.repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const GOLDEN_CASES: readonly {
  kind: TemplateKind;
  title: string;
  id: string;
  path: string;
}[] = [
  { kind: 'note', title: 'Sample Idea', id: id(1), path: 'permanent/sample_idea.org' },
  { kind: 'literature', title: 'Sample Novel', id: id(2), path: 'literature/sample_novel.org' },
  { kind: 'moc', title: 'Sample Topic', id: id(3), path: 'maps/sample_topic.org' },
  { kind: 'person', title: 'Robin Sample', id: id(4), path: 'people/robin_sample.org' },
];
