import type { ReactNode } from 'react';
import { Toast } from '../components/Toast';
import { ACCESSORY_BAR_HEIGHT, AccessoryBar } from './AccessoryBar';
import { DockedToolbar } from './DockedToolbar';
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
  /**
   * What follows the toolbar (a section field's Save and Cancel). A docked
   * toolbar and this share one footer (one row in landscape); otherwise it
   * just follows the field.
   */
  footer?: ReactNode;
}

/**
 * The editing toolbar around an editor host: the inline toolbar or the
 * accessory bar (whichever the device uses), the link picker, the tag prompt
 * and the refused-link toast. It owns what the buttons do; the host only
 * passes the state from `useEditorToolbar`.
 */
export function EditorToolbar({ toolbar, children, footer }: EditorToolbarProps) {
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
      {/* One wrapper whether or not the toolbar is docked (`contents` when it
          is not), so the footer (Save, Cancel) is never re-parented: a
          conflict hides the toolbar while focus is on Save or Close.
          Phone: toolbar then actions, never overlapping. Wide but short
          (landscape): one row, toolbar left and actions right. */}
      <div
        data-docked-footer=""
        className={
          t.showDocked
            ? 'flex flex-none flex-col gap-3 [@media(min-width:600px)_and_(max-height:500px)]:flex-row [@media(min-width:600px)_and_(max-height:500px)]:items-center'
            : 'contents'
        }
      >
        {t.showDocked && (
          <div
            data-accessory-bar-host=""
            onBlur={t.onBarBlur}
            onKeyDown={t.onBarKeyDown}
            className="min-w-0 [@media(min-width:600px)_and_(max-height:500px)]:max-w-80 [@media(min-width:600px)_and_(max-height:500px)]:flex-1"
          >
            <DockedToolbar onAction={t.onAction} actions={t.actions} />
          </div>
        )}
        {footer}
      </div>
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
        hasSelection={t.picker?.hasSelection ?? false}
        edit={t.picker?.edit ?? null}
        onEdit={t.pickEdit}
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
