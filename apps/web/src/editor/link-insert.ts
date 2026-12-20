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
import { linkAt, linkDisplayFormat, orgLink } from '@org-roam-pocket/org';

import { EditorSelection, Text, type EditorState, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** A note chosen in the picker: its ID and the description to write. */
export interface IdLinkTarget {
  id: string;
  /** The note's title, or the alias the query matched (spec "Insert by alias"). */
  description: string;
}

/**
 * A web, mail or phone link typed or pasted into the picker (specs/link-picker
 * "Insert an external link"): the link path as written (`https://...`,
 * `mailto:...`) and the optional text. A blank description writes `[[url]]`.
 * Told apart from {@link IdLinkTarget} by its `url`, so every existing note
 * call site keeps its shape.
 */
export interface UrlLinkTarget {
  url: string;
  description: string;
}

/** What the picker chose: a note by ID, or a URL; with the description to write. */
export type LinkTarget = IdLinkTarget | UrlLinkTarget;

/** The unescaped link path a target writes: `id:<ID>` or the URL. */
export function targetPath(target: LinkTarget): string {
  return 'url' in target ? target.url : `id:${target.id}`;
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
 * by `org-link-display-format`, is the description (review decision 54), for
 * a URL as for a note; as in Emacs (`org-link-make-string`), a description
 * that is blank (a whitespace selection, or a selected link whose
 * description is blank) is left out: `[[id:<ID>]]`, `[[<url>]]`. With no
 * selection it inserts at the cursor. The cursor ends after the link.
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
  const insert = orgLink({ path: targetPath(target), description });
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

/**
 * An existing bracket link under the cursor or selection, as the link action
 * finds it (specs/link-picker "Edit an existing link"). `text` is the link
 * as written, kept to check the range still holds it when the edit lands.
 */
export interface LinkEdit {
  from: number;
  to: number;
  /** The unescaped link path: `id:<ID>`, a URL, ... */
  path: string;
  /** The description as written; null for `[[path]]`. */
  description: string | null;
  text: string;
}

/** What the edit sheet decided: write this target, or take the link out (the description stays as plain text). */
export type LinkEditChange = { kind: 'save'; target: LinkTarget } | { kind: 'remove' };

/**
 * The bracket link the main selection sits in (a cursor strictly inside it,
 * or a selection within it), or null: the link action then inserts. A link
 * across a line break is not found, so that case falls back to insert too.
 */
export function linkEditAt(state: EditorState): LinkEdit | null {
  const { from, to } = state.selection.main;
  const hit = linkAt(state.doc.toString(), from, to);
  if (!hit) return null;
  return { ...hit, text: state.doc.sliceString(hit.from, hit.to) };
}

/**
 * The edit's transaction: one replacement over the link's range and nothing
 * else (so CRLF and every other byte around it stay as they were). Save
 * writes the target as `orgLink` does, Remove writes the description (the
 * target when there is none). The cursor ends after the replacement.
 */
export function linkEditSpec(
  edit: LinkEdit,
  change: LinkEditChange,
): TransactionSpec & { insert: string; from: number; to: number } {
  const insert =
    change.kind === 'remove'
      ? (edit.description ?? edit.path)
      : orgLink({ path: targetPath(change.target), description: change.target.description });
  const { from, to } = edit;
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
 * Applies the edit as one transaction under the ID lock. Returns false
 * (document unchanged) when the editor is read-only, the range no longer
 * holds the link, or the lock refused the change; all or nothing, as
 * {@link insertLink}. A save that changes neither the target nor the text
 * leaves the document alone and returns true (an unusual link round-trips
 * byte for byte).
 */
export function editLink(view: EditorView, edit: LinkEdit, change: LinkEditChange): boolean {
  if (view.state.readOnly) return false;
  if (
    edit.to > view.state.doc.length ||
    view.state.doc.sliceString(edit.from, edit.to) !== edit.text
  )
    return false;
  if (
    change.kind === 'save' &&
    targetPath(change.target) === edit.path &&
    change.target.description === (edit.description ?? '')
  )
    return true;
  const { insert, from, to, ...spec } = linkEditSpec(edit, change);
  const expected = view.state.doc.replace(from, to, Text.of([insert]));
  const tr = view.state.update(spec);
  if (!tr.newDoc.eq(expected)) return false;
  view.dispatch(tr);
  return true;
}
