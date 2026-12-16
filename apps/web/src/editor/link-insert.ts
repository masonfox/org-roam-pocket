/**
 * Task 7.2: inserting an org-roam link from the picker (specs/link-picker
 * "Insert a link", "Cancel leaves text untouched", "Link targets a stable ID").
 *
 * The link is always `[[id:<ID>][<description>]]`: by ID, never by title, so a
 * title renamed in Emacs does not break it. A journal day's ID is its date, so
 * its link is `[[id:2026-12-09][<journal title>]]` with no special case.
 *
 * The text is built as Emacs's `org-link-make-string` builds it (org-roam's
 * `org-roam-node-insert` calls it): the description is trimmed, a `]` that
 * would end it early gets a zero-width space after it, and `[`, `]` and the
 * backslashes before them in the link part are escaped with a backslash.
 *
 * With text selected (and no typed `[[`), the link replaces the selection and
 * the selected text becomes its description, as `org-roam-node-insert` does
 * (review decision 54, 2026-12-15): Emacs reads the region with
 * `org-link-display-format` (a link inside it is reduced to its description),
 * starts the node search from it, deletes the region and writes the link with
 * the region text as description.
 *
 * Insertion is one ordinary editor transaction, so the ID lock (task 6.2) still
 * applies and nothing outside the replaced range changes: no line break is
 * written, so CRLF and every other byte around the link stay as they were. It
 * is all or nothing: when the lock would keep only part of it, nothing changes.
 */
import { linkDisplayFormat } from '@org-roam-pocket/org';
import { EditorSelection, Text, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** What the picker chose: the note's ID and the description to write. */
export interface LinkTarget {
  id: string;
  /** The note's title, or the alias the query matched (spec "Insert by alias"). */
  description: string;
}

/**
 * Where the picker was opened by typing `[[`: `from` is the first `[`, `to` the
 * cursor when it opened (after any query text one input typed with the
 * brackets). Kept mapped through later changes by the caller.
 */
export interface LinkTrigger {
  from: number;
  to: number;
}

const ZWSP = '​';

/** `org-link-escape`: backslash-escape brackets, and the backslashes before a bracket or at the end. */
export function escapeLinkPath(path: string): string {
  // One pass: each backslash run is read once, then doubled only when a
  // bracket or the end of the path follows it (linear in the path length).
  let out = '';
  let i = 0;
  while (i < path.length) {
    const c = path.charAt(i);
    if (c === '[' || c === ']') {
      out += `\\${c}`;
      i++;
    } else if (c === '\\') {
      let j = i;
      while (j < path.length && path[j] === '\\') j++;
      const run = path.slice(i, j);
      const next = path[j];
      out += next === undefined || next === '[' || next === ']' ? run + run : run;
      i = j;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

/**
 * The description as `org-link-make-string` writes it: trimmed; no two
 * consecutive `]` and no trailing `]` (a zero-width space is put between /
 * after them). Empty after trimming: no description. A line break inside it
 * (a quoted alias may decode `\\n` into one) becomes one space, so a link is
 * always written on one line.
 */
export function cleanDescription(description: string): string {
  const trimmed = description.replace(/[\r\n]+/gu, ' ').trim();
  if (!trimmed) return '';
  return trimmed.replace(/\]$/u, `]${ZWSP}`).replace(/\](?=\])/gu, `]${ZWSP}`);
}

/** `[[id:<ID>][<description>]]`, or `[[id:<ID>]]` when the description is empty. */
export function orgIdLink(target: LinkTarget): string {
  const path = escapeLinkPath(`id:${target.id}`);
  const desc = cleanDescription(target.description);
  return desc ? `[[${path}][${desc}]]` : `[[${path}]]`;
}

/**
 * Whether the trigger range still holds the typed `[[` and query: it starts
 * with `[[`, stays on one line and does not run past the document.
 */
function validTrigger(state: EditorState, trigger: LinkTrigger): boolean {
  const { from, to } = trigger;
  if (from < 0 || to < from + 2 || to > state.doc.length) return false;
  const text = state.doc.sliceString(from, to);
  return text.startsWith('[[') && !text.includes('\n') && !text.slice(2).includes(']]');
}

/**
 * The selected text as the picker's starting query (Emacs: the region read by
 * `org-link-display-format` is `org-roam-node-read`'s initial input), line
 * breaks as one space; null when nothing is selected or the text is blank.
 */
export function selectionDescription(state: EditorState): string | null {
  const { from, to } = state.selection.main;
  if (from === to) return null;
  const text = linkDisplayFormat(state.doc.sliceString(from, to)).replace(/\s+/gu, ' ').trim();
  return text || null;
}

/**
 * The transaction that inserts the link. With a valid trigger it replaces the
 * typed `[[` and query (spec "Picker opened by double brackets"). Otherwise,
 * with text selected, it replaces the selection and the selected text, read
 * by `org-link-display-format`, is the description (review decision 54); as
 * in Emacs (`org-link-make-string`), a description that is blank (a
 * whitespace selection, or a selected link whose description is blank) is
 * left out: `[[id:<ID>]]`. With no selection it inserts at the cursor. The
 * cursor ends after the link.
 */
export function linkInsertion(
  state: EditorState,
  target: LinkTarget,
  trigger: LinkTrigger | null = null,
): TransactionSpec & { insert: string; from: number; to: number } {
  let from: number;
  let to: number;
  let description = target.description;
  if (trigger && validTrigger(state, trigger)) {
    ({ from, to } = trigger);
  } else {
    ({ from, to } = state.selection.main);
    if (from < to) description = linkDisplayFormat(state.doc.sliceString(from, to));
  }
  const insert = orgIdLink({ id: target.id, description });
  return {
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + insert.length),
    userEvent: 'input.link',
    scrollIntoView: true,
    insert,
    from,
    to,
  };
}

/**
 * Inserts the link into the editor. Returns false (document unchanged) when
 * the editor is read-only or the ID lock refused the change, for example a
 * cursor inside a locked `:ID:` line or a selection that reaches into one.
 * All or nothing: when the lock would keep only part of the change (a
 * selection partly in the locked lines), nothing is dispatched.
 */
export function insertLink(
  view: EditorView,
  target: LinkTarget,
  trigger: LinkTrigger | null = null,
): boolean {
  if (view.state.readOnly) return false;
  const { insert, from, to, ...spec } = linkInsertion(view.state, target, trigger);
  const expected = view.state.doc.replace(from, to, Text.of([insert]));
  // The transaction as the change filters (the ID lock) leave it.
  const tr = view.state.update(spec);
  if (!tr.newDoc.eq(expected)) return false;
  view.dispatch(tr);
  return true;
}
