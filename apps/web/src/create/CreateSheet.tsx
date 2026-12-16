import type { NotesApi } from '../api/client';
import { Sheet } from '../components/Sheet';
import type { StatusUpdate } from '../sync/status';
import { CreateFlow } from './CreateFlow';
import type { Created } from './useCreateNote';

interface CreateSheetProps {
  /** The title to start from, or null when closed. */
  title: string | null;
  api: NotesApi;
  online: boolean;
  onStatus?: ((s: StatusUpdate) => void) | undefined;
  onCreated: (note: Created) => void;
  onOpenExisting: (id: string) => void;
  onClose: () => void;
}

/**
 * Template choice and title step in a sheet (batch 8): the link picker's
 * "Create note “q”" opens it over the editor, so the editor and its picker
 * stay where they are while the note is created.
 */
export function CreateSheet({ title, onClose, ...rest }: CreateSheetProps) {
  return (
    <Sheet open={title !== null} onClose={onClose} title="New note" adaptive>
      {title !== null && <CreateFlow initialTitle={title} {...rest} />}
    </Sheet>
  );
}
