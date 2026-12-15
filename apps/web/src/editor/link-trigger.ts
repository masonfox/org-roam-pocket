/**
 * Typing `[[` opens the link picker (decision record 6.3; batch 7). The typed
 * text is inserted as usual; after it lands, when the input just completed an
 * opening `[[` on the cursor's line (and no `]]` follows it before the
 * cursor), `onLinkTrigger` is called with the text between `[[` and the cursor
 * (empty when `[[` was just typed; the rest of the input when one input such as
 * an autocorrect or composition inserted `[[` and more), and the range of
 * the typed `[[` and that text, which a pick replaces (task 7.2).
 */
import type { Extension } from '@codemirror/state';
import type { LinkTrigger } from './link-insert';
import { EditorView } from '@codemirror/view';

/**
 * Pure part: given the line text before the cursor after the input and the
 * length of the inserted text at its end, the would-be query, or null when the
 * input did not complete an opening `[[`.
 */
export function linkQueryAfterInput(before: string, insertedLength: number): string | null {
  const open = before.lastIndexOf('[[');
  if (open === -1) return null;
  // The `[[` must end inside the inserted text.
  if (open + 2 <= before.length - insertedLength) return null;
  const query = before.slice(open + 2);
  if (query.includes(']]')) return null;
  return query;
}

export function linkTrigger(
  onLinkTrigger: (query: string, trigger: LinkTrigger) => void,
): Extension {
  return EditorView.inputHandler.of((view, from, to, text, insert) => {
    if (!text.includes('[')) return false;
    view.dispatch(insert());
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head);
    const query = linkQueryAfterInput(line.text.slice(0, head - line.from), text.length);
    if (query !== null) onLinkTrigger(query, { from: head - query.length - 2, to: head });
    return true;
  });
}
