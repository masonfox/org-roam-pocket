import type { NotesApi } from '../api/client';
import { Sheet } from '../components/Sheet';
import { useBarBottom } from '../editor/keyboard';
import type { ClaimStatus } from '../sync/status-owner';
import { CreateFlow } from './CreateFlow';
import type { Created } from './useCreateNote';

interface CreateSheetProps {
  /** The title to start from, or null when closed. */
  title: string | null;
  api: NotesApi;
  online: boolean;
  claimStatus?: ClaimStatus | undefined;
  onCreated: (note: Created) => void;
  onOpenExisting: (id: string, title: string) => void;
  /** The duplicate's action wording (the link picker: "Link to", Q76). */
  existingVerb?: 'Open' | 'Link to';
  /** The file being written in a field: refused as the parent. */
  openFile?: string | undefined;
  onClose: () => void;
}

/**
 * Template choice and title step in a sheet (batch 8): the link picker's
 * "Create note “q”" opens it over the editor, so the editor and its picker
 * stay where they are while the note is created.
 */
export function CreateSheet({ title, onClose, ...rest }: CreateSheetProps) {
  // A phone's keyboard covers the page bottom: the sheet sits on it.
  const keyboard = useBarBottom();
  return (
    <Sheet
      open={title !== null}
      onClose={onClose}
      title="New note"
      adaptive
      keyboardInset={keyboard}
    >
      {title !== null && <CreateFlow initialTitle={title} {...rest} />}
    </Sheet>
  );
}
