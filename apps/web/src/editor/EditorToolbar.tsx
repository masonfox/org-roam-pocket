import type { ReactNode } from 'react';
import { Toast } from '../components/Toast';
import { ACCESSORY_BAR_HEIGHT, AccessoryBar } from './AccessoryBar';
import { InlineToolbar } from './InlineToolbar';
import type { ActionId } from './commands';
import { LinkPicker } from './LinkPicker';
import { TagPrompt } from './TagPrompt';
import type { EditorToolbarState } from './useEditorToolbar';

/** Room to scroll the last line above the bar and the keyboard (spec "Bar follows the keyboard"). */
export function editorBarPadding(toolbar: Pick<EditorToolbarState, 'showBar' | 'keyboardHeight'>) {
  return toolbar.showBar
    ? { paddingBottom: `${toolbar.keyboardHeight + ACCESSORY_BAR_HEIGHT + 16}px` }
    : undefined;
}

const NO_ACTIONS: readonly never[] = [];

interface EditorToolbarProps {
  /** From `useEditorToolbar`. */
  toolbar: EditorToolbarState;
  /** The editor host: the inline toolbar goes above it, the accessory bar right after it. */
  children: ReactNode;
  /**
   * A section field's Save and Cancel: at the end of the accessory bar on a
   * phone (`showDocked`), else following the field.
   */
  footer?: ReactNode;
  /** The accessory bar's actions as chips (the composers). */
  chips?: boolean;
  /** Passed straight through to `AccessoryBar` (see there): this host's screen
   * keeps the shell's tab bar showing beneath the bar on a phone. */
  restsOnTabBar?: boolean;
  /** See `AccessoryBar`. */
  inline?: boolean;
  /** See `InlineToolbar`. */
  shortcuts?: readonly ActionId[];
}

/**
 * The editing toolbar around an editor host: the inline toolbar or the
 * accessory bar (whichever the device uses), the link picker, the tag prompt
 * and the refused-link toast. It owns what the buttons do; the host only
 * passes the state from `useEditorToolbar`.
 */
export function EditorToolbar({
  toolbar,
  children,
  footer,
  chips = false,
  restsOnTabBar = false,
  inline = false,
  shortcuts,
}: EditorToolbarProps) {
  const t = toolbar;
  return (
    <>
      {t.showInline && (
        <InlineToolbar onAction={t.onAction} actions={t.actions} shortcuts={shortcuts} />
      )}
      {children}
      {/* Placed right after the text (it is fixed above the keyboard), so Tab
          from the text reaches it next; Escape goes back to the text (C22). */}
      {t.showBar && (
        <div data-accessory-bar-host="" onBlur={t.onBarBlur} onKeyDown={t.onBarKeyDown}>
          <AccessoryBar
            onAction={t.onAction}
            actions={t.actions}
            chips={chips}
            restsOnTabBar={restsOnTabBar}
          />
        </div>
      )}
      {/* A phone's section field: its bar, with Save and Cancel, stays while
          the field is open (not tied to focus: the picker and the tag prompt
          blur the text). A conflict leaves the actions and no formatting. */}
      {t.showDocked ? (
        <div data-accessory-bar-host="" onBlur={t.onBarBlur} onKeyDown={t.onBarKeyDown}>
          <AccessoryBar
            onAction={t.onAction}
            actions={t.conflict ? NO_ACTIONS : t.actions}
            chips
            end={footer}
            restsOnTabBar={restsOnTabBar}
            inline={inline}
          />
        </div>
      ) : (
        footer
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
