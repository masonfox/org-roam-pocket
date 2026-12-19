import type { ReactNode } from 'react';
import { Toast } from '../components/Toast';
import { ACCESSORY_BAR_HEIGHT, AccessoryBar } from './AccessoryBar';
import { InlineToolbar } from './InlineToolbar';
import { LinkPicker } from './LinkPicker';
import { TagPrompt } from './TagPrompt';
import type { EditorToolbarState } from './useEditorToolbar';

/** Room to scroll the last line above the bar and the keyboard (spec "Bar follows the keyboard"). */
export function editorBarPadding(toolbar: Pick<EditorToolbarState, 'showBar' | 'keyboardHeight'>) {
  return toolbar.showBar
    ? { paddingBottom: `${toolbar.keyboardHeight + ACCESSORY_BAR_HEIGHT + 16}px` }
    : undefined;
}

interface EditorToolbarProps {
  /** From `useEditorToolbar`. */
  toolbar: EditorToolbarState;
  /** The editor host: the inline toolbar goes above it, the accessory bar right after it. */
  children: ReactNode;
}

/**
 * The editing toolbar around an editor host: the inline toolbar or the
 * accessory bar (whichever the device uses), the link picker, the tag prompt
 * and the refused-link toast. It owns what the buttons do; the host only
 * passes the state from `useEditorToolbar`.
 */
export function EditorToolbar({ toolbar, children }: EditorToolbarProps) {
  const t = toolbar;
  return (
    <>
      {t.showInline && <InlineToolbar onAction={t.onAction} actions={t.actions} />}
      {children}
      {/* Placed right after the text (it is fixed above the keyboard), so Tab
          from the text reaches it next; Escape goes back to the text (C22). */}
      {t.showBar && (
        <div data-accessory-bar-host="" onBlur={t.onBarBlur} onKeyDown={t.onBarKeyDown}>
          <AccessoryBar onAction={t.onAction} actions={t.actions} />
        </div>
      )}
      {/* Both sheets close when the editor turns read-only (a conflict). */}
      <LinkPicker
        open={t.picker !== null && !t.readOnly}
        initialQuery={t.picker?.query ?? ''}
        anchor={t.picker?.anchor ?? null}
        nodes={t.indexNodes}
        indexError={t.indexError}
        {...(t.onRetryIndex ? { onRetryIndex: t.onRetryIndex } : {})}
        related={t.related}
        noteId={t.noteId}
        {...(t.picker ? { now: t.picker.now } : {})}
        {...(t.createNote ? { createNote: t.createNote } : {})}
        onPick={t.pickLink}
        onClose={t.closePicker}
      />
      <TagPrompt
        open={t.tagOpen && !t.readOnly}
        tags={t.tags}
        onPick={t.pickTag}
        onClose={() => t.setTagOpen(false)}
      />
      {t.toast && <Toast message={t.toast} onDismiss={() => t.setToast(null)} />}
    </>
  );
}
