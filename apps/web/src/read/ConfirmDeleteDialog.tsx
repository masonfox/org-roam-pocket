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
  return (
    <Sheet
      open={title !== null}
      onClose={busy ? () => undefined : onCancel}
      title={`Delete ${title ?? ''}?`}
      adaptive
    >
      <div data-confirm-delete>
        {sentence && (
          <p data-link-count className="type-body m-0 mb-2 text-ink">
            {sentence}
          </p>
        )}
        <p className="type-ui m-0 mb-4 text-muted">
          The file is removed from your notes. You can undo for a few seconds afterwards.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button data-autofocus disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" disabled={busy} onClick={onConfirm}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
