/**
 * The delete-confirm dialog shown when a subtree holds a heading with its
 * own `:ID:` (section-actions "Delete with Undo", the note-own-ID exception):
 * shared by Today (`TodayScreen`) and the Note view (`NoteScreen`), both of
 * which had near-verbatim copies of this markup (Multi Review conv-1) —
 * exactly the kind of duplication that let the copy drift from the approved
 * mockup (a11y-1, a11y-2) in one screen and not be caught in the other.
 *
 * Copy follows the mockup (`section-actions-mockup.html`, `confirmDlg`):
 * state plainly which heading(s) are their own note, list the linking notes
 * as an actual list, and add the subtopics-will-be-deleted-too sentence when
 * the subtree holds descendants. With zero backlinks this says plainly that
 * no other notes link here — it never also claims "those links will stop
 * working" (there are none): that combination contradicted itself.
 */
import { Button } from './Button';
import { Sheet } from './Sheet';

export interface DeleteConfirmLink {
  sourceId: string;
  sourceTitle: string;
}

export interface DeleteSubtreeConfirmProps {
  name: string;
  /** The heading itself (not a descendant) carries a `:ID:`. */
  ownNote: boolean;
  /** Descendant headings with their own `:ID:`, besides the heading itself. */
  descendantNoteCount: number;
  /** Descendant headings in the subtree, own-note or not (sheet's subtopics sentence). */
  subtopics: number;
  linking: readonly DeleteConfirmLink[] | null;
  fetchFailed: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const subtopicsPhrase = (n: number) => (n === 1 ? '1 subtopic' : `${n} subtopics`);

/** Which heading(s) in the subtree are their own note — worded for exactly what is true. */
export function ownNoteSentence(ownNote: boolean, descendantNoteCount: number): string | null {
  if (ownNote) return 'This heading is a note of its own.';
  if (descendantNoteCount === 1) return 'One of its subtopics is a note of its own.';
  if (descendantNoteCount > 1)
    return `${descendantNoteCount} of its subtopics are notes of their own.`;
  return null;
}

/** The backlinks sentence: never claims "will stop working" when there are none. */
export function linksSentence(linking: readonly DeleteConfirmLink[]): string {
  if (linking.length === 0) return 'No other notes link here.';
  const n = linking.length;
  return `${n} note${n === 1 ? '' : 's'} link${n === 1 ? 's' : ''} to it, and ${
    n === 1 ? 'that link' : 'those links'
  } will stop working:`;
}

export function DeleteSubtreeConfirm({
  name,
  ownNote,
  descendantNoteCount,
  subtopics,
  linking,
  fetchFailed,
  busy,
  onCancel,
  onConfirm,
}: DeleteSubtreeConfirmProps) {
  const ownSentence = ownNoteSentence(ownNote, descendantNoteCount);
  return (
    <Sheet open onClose={onCancel} title={`Delete “${name}”?`} layout="confirm">
      <div data-confirm-body className="type-body m-0 mb-3 text-ink">
        {fetchFailed ? (
          <p className="m-0 mb-2">Could not check which notes link here.</p>
        ) : linking === null ? (
          <p className="m-0 mb-2" role="status">
            Checking which notes link here…
          </p>
        ) : (
          <>
            <p className="m-0 mb-2">
              {ownSentence ? `${ownSentence} ` : ''}
              {linksSentence(linking)}
            </p>
            {linking.length > 0 && (
              <ul data-confirm-links className="m-0 mb-2 list-disc pl-5 break-words text-org-link">
                {linking.map((r) => (
                  <li key={r.sourceId}>{r.sourceTitle}</li>
                ))}
              </ul>
            )}
          </>
        )}
        {subtopics > 0 && (
          <p className="m-0">Its {subtopicsPhrase(subtopics)} will be deleted too.</p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="quiet" className="text-ink!" onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="danger-solid"
          onClick={onConfirm}
          disabled={busy || (linking === null && !fetchFailed)}
        >
          Delete
        </Button>
      </div>
    </Sheet>
  );
}
