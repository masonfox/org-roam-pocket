/**
 * A plain `<textarea>` presented as the editor surface the toolbar drives
 * (`useEditorToolbar`, `runAction`, `insertLink`, `editLink`): Today's
 * composers stay textareas (the start screen loads no CodeMirror), yet their
 * toolbar is the editor's, not a copy.
 *
 * The composers' text is one heading's text: its first line is the heading,
 * the rest its body (the stars are drawn in the margin or added when it is
 * sent). The pure transforms look for a heading line (TODO and tag go on it,
 * a list item goes below it), so the adapter shows them the text behind a
 * virtual heading (stars of the entry's level) and takes it off again: every
 * position is shifted by it, and no change ever reaches it. A transform
 * therefore always finds its heading, so a composer never needs
 * `headingOnly`.
 *
 * Only the members the toolbar touches exist: `state` (a fresh state of the
 * current text and selection), `dispatch`, `focus`, `hasFocus`, `contentDOM`
 * and `coordsAtPos` (a textarea has no per-character geometry: null, which
 * the picker takes as "no anchor", as a phone always does).
 */
import { EditorSelection, EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** What stands in for the heading's stars while the transforms run. */
export const virtualHeading = (level: number): string => `${'*'.repeat(level)} `;

/** The composer behind the adapter, read live (the text is React state). */
export interface TextareaHost {
  field: HTMLTextAreaElement;
  /** The text now held (state), read on every use. */
  text: () => string;
  /** The field cannot be changed (its send is out). */
  readOnly: () => boolean;
  /** The stars the entry's heading will have (1, a topic, when omitted). */
  level?: () => number;
  /** Replaces the text (state); the field shows it on the next render. */
  setText: (text: string) => void;
}

/** A change made but not yet shown by the field: its text, and where the caret goes once it is. */
interface Pending {
  text: string;
  anchor: number;
  head: number;
}

export class TextareaView {
  private pending: Pending | null = null;

  constructor(private readonly host: TextareaHost) {}

  private get heading(): string {
    return virtualHeading(this.host.level?.() ?? 1);
  }

  /** The field, where the toolbar tracks focus and gives it back. */
  get contentDOM(): HTMLElement {
    return this.host.field;
  }

  get hasFocus(): boolean {
    return this.host.field.ownerDocument.activeElement === this.host.field;
  }

  /** The text behind the virtual heading, with the field's selection (or the one a change just set). */
  get state(): EditorState {
    this.settle();
    const { field } = this.host;
    const text = this.pending?.text ?? this.host.text();
    const heading = this.heading;
    const doc = heading + text;
    const clamp = (n: number) => Math.min(Math.max(n, 0), text.length) + heading.length;
    const from = this.pending ? this.pending.anchor : field.selectionStart;
    const to = this.pending ? this.pending.head : field.selectionEnd;
    const backward = !this.pending && field.selectionDirection === 'backward';
    return EditorState.create({
      doc,
      selection: backward
        ? EditorSelection.single(clamp(to), clamp(from))
        : EditorSelection.single(clamp(from), clamp(to)),
      extensions: [EditorState.readOnly.of(this.host.readOnly())],
    });
  }

  /** Applies a transaction (or a spec of one) to the text; one that reaches the virtual heading is dropped. */
  dispatch(arg: Transaction | TransactionSpec): void {
    const tr = arg instanceof Transaction ? arg : this.state.update(arg);
    const doc = tr.newDoc.toString();
    const heading = this.heading;
    if (!doc.startsWith(heading) || this.host.readOnly()) return;
    const text = doc.slice(heading.length);
    const { anchor, head } = tr.newSelection.main;
    const back = (n: number) => Math.min(Math.max(n - heading.length, 0), text.length);
    const shown = this.host.text() === text;
    this.pending = { text, anchor: back(anchor), head: back(head) };
    if (shown) this.settle();
    else this.host.setText(text);
  }

  focus(): void {
    this.host.field.focus();
  }

  coordsAtPos(): null {
    return null;
  }

  /**
   * Puts the caret where the last change left it, once the field shows that
   * change. Called after every render of the host (the field then holds the
   * new text) and before every read of the state.
   */
  settle(): void {
    const p = this.pending;
    if (!p || this.host.field.value !== p.text) return;
    this.pending = null;
    const { field } = this.host;
    const start = Math.min(p.anchor, p.head);
    const end = Math.max(p.anchor, p.head);
    // A backward selection (head before anchor) stays backward.
    const direction = p.head < p.anchor ? 'backward' : 'forward';
    if (
      field.selectionStart !== start ||
      field.selectionEnd !== end ||
      field.selectionDirection !== direction
    ) {
      field.setSelectionRange(start, end, direction);
    }
  }

  /** The toolbar's hooks are typed on CodeMirror's view; this is the subset they use. */
  asEditorView(): EditorView {
    return this as unknown as EditorView;
  }
}
