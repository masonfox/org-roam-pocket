import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, highlightSpecialChars, keymap } from '@codemirror/view';
import { cursorAboveBar } from './AccessoryBar';
import { editorKeymap, type ActionId } from './commands';
import { crlfKeymap, crlfLineBreaks } from './crlf';
import { idLock, lockedHistoryKeymap } from './id-lock';
import type { LinkTrigger } from './link-insert';
import { linkTrigger } from './link-trigger';
import { orgLanguage } from './org-language';

export interface EditorSetupOptions {
  /**
   * `Mod-k` and `[[`: open the link picker, with the query typed after `[[`
   * and the range a pick replaces (null for `Mod-k`).
   */
  onLink?: (query: string, trigger: LinkTrigger | null) => void;
  /** `Mod-s`. */
  onSave?: () => void;
  /** See `KeymapHandlers.onHeading`. */
  onHeading?: ((id: 'headingDown' | 'headingUp') => void) | undefined;
  /** Every document change (draft, idle timer). */
  onChange?: (text: string) => void;
  /** The toolbar actions on offer (all when omitted): the others get no shortcut either. */
  actions?: readonly ActionId[];
  /**
   * The height of a bar fixed over the text (the cursor line stays above it).
   * 0 where the toolbar sits in the card instead (a section field on a phone).
   */
  barHeight?: number;
  /** More extensions (for example a compartment for read-only after a conflict). */
  extra?: Extension;
}

/**
 * Renders control characters as CodeMirror does by default, except the `\r`
 * of a CRLF line ending, which is kept in the line text (the line separator
 * is `\n` only) and drawn as nothing.
 */
function renderSpecial(code: number, description: string | null, placeholder: string) {
  const span = document.createElement('span');
  if (code === 13) {
    span.setAttribute('aria-hidden', 'true');
    return span;
  }
  span.textContent = placeholder;
  span.className = 'cm-specialChar';
  if (description) span.title = description;
  return span;
}

const editorTheme = EditorView.theme({
  '&': {
    color: 'var(--ink)',
    backgroundColor: 'transparent',
    fontFamily: 'var(--font-code)',
    fontSize: 'calc(15 * var(--type-unit))',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.6' },
  // The text measure stays readable on wide screens (Mason, batch 9): about 75 characters.
  '.cm-content': { caretColor: 'var(--ink)', padding: '8px 0 24px', maxWidth: '75ch' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
});

const noop = (): void => undefined;

/**
 * Every extension the editor uses, in one place, so the app and the
 * byte-preservation test (6.5) run the same set. Nothing here rewrites text:
 * the line separator is `\n` only, so CRLF and lone-LF lines, trailing
 * whitespace and a missing final newline survive byte for byte.
 */
export function editorExtensions(opts: EditorSetupOptions = {}): Extension {
  const onLink = opts.onLink ?? noop;
  return [
    EditorState.lineSeparator.of('\n'),
    highlightSpecialChars({ render: renderSpecial, addSpecialChars: /\r/ }),
    history(),
    editorKeymap({
      onLink: () => onLink('', null),
      onSave: opts.onSave ?? noop,
      actions: opts.actions,
      onHeading: opts.onHeading,
    }),
    keymap.of([...crlfKeymap(defaultKeymap), ...lockedHistoryKeymap(historyKeymap)]),
    orgLanguage(),
    idLock(),
    crlfLineBreaks(),
    linkTrigger(onLink),
    cursorAboveBar(opts.barHeight),
    EditorView.lineWrapping,
    editorTheme,
    // Spellcheck on, autocorrect left at CodeMirror's "off": it would rewrite org syntax.
    EditorView.contentAttributes.of({
      'aria-label': 'Note text',
      autocapitalize: 'sentences',
      spellcheck: 'true',
    }),
    opts.extra ?? [],
    EditorView.updateListener.of((u) => {
      if (u.docChanged) opts.onChange?.(u.state.doc.toString());
    }),
  ];
}

export function createEditorState(text: string, opts: EditorSetupOptions = {}): EditorState {
  return EditorState.create({ doc: text, extensions: editorExtensions(opts) });
}
