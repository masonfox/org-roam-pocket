import { useId } from 'react';
import { Button } from '../components/Button';
import { Sheet } from '../components/Sheet';

/** The sentence under the title: how many notes link here (delete-note, read-view). */
export function linkCountSentence(count: number | null): string | null {
  if (count === null) return null;
  if (count === 0) return 'No other notes link here.';
  return `${count} ${count === 1 ? 'note links' : 'notes link'} here and will show a missing link.`;
}

interface ConfirmDeleteDialogProps {
  /** The note's title; null while the dialog is closed. */
  title: string | null;
  /** Notes linking to it; null when not known (the sentence is left out). */
  linkCount: number | null;
  /** The delete is out: the buttons wait. */
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * "Delete <title>?": the one confirmation before a note's file is removed.
 * A modal dialog (Sheet: `showModal`, Escape and a backdrop press cancel, focus
 * returns to the control that opened it, the "…" button). Cancel has focus;
 * Delete is the only destructive target.
 */
export function ConfirmDeleteDialog({
  title,
  linkCount,
  busy,
  onConfirm,
  onCancel,
}: ConfirmDeleteDialogProps) {
  const sentence = linkCountSentence(linkCount);
  const sentenceId = useId();
  // Busy: the buttons are aria-disabled, not `disabled`, so the one holding focus (Delete,
  // just pressed) keeps it; a disabled focused button drops focus to the page behind.
  const busyProps = busy ? { 'aria-disabled': true, 'data-busy': '' } : {};
  const busyClass = busy ? 'cursor-not-allowed opacity-50' : '';
  return (
    <Sheet
      open={title !== null}
      onClose={busy ? () => undefined : onCancel}
      title={`Delete ${title ?? ''}?`}
      adaptive
      {...(sentence ? { describedBy: sentenceId } : {})}
    >
      <div data-confirm-delete>
        {sentence && (
          <p id={sentenceId} data-link-count className="type-body m-0 mb-2 text-ink">
            {sentence}
          </p>
        )}
        <p className="type-ui m-0 mb-4 text-muted">
          The file is removed from your notes. You can undo for a few seconds afterwards.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            data-autofocus
            className={busyClass}
            {...busyProps}
            onClick={busy ? undefined : onCancel}
          >
            Cancel
          </Button>
          <Button variant="danger" className={busyClass} {...busyProps} onClick={onConfirm}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
