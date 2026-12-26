/**
 * The link picker's "Create note “q”": the template choice in a sheet over
 * whatever is being written (the note editor, a section field, a composer).
 * The host passes `createNote` to its picker and renders `sheet`; the promise
 * settles when the note exists or the sheet is closed, and the picker inserts
 * the link.
 */
import { useCallback, useState } from 'react';
import type { NotesApi } from '../api/client';
import type { CreateNoteHandler, CreateNoteResult } from '../editor/create-note';
import type { ClaimStatus } from '../sync/status-owner';
import { CreateSheet } from './CreateSheet';

interface Request {
  title: string;
  settle: (r: CreateNoteResult) => void;
}

export function useCreateFromPicker({
  api,
  online,
  claimStatus,
  openFile,
}: {
  api: NotesApi;
  online: boolean;
  claimStatus?: ClaimStatus | undefined;
  /** The file being written in a field: refused as the new note's parent. */
  openFile?: string | undefined;
}) {
  const [request, setRequest] = useState<Request | null>(null);
  const createNote = useCallback<CreateNoteHandler>(
    (title) =>
      new Promise<CreateNoteResult>((settle) => {
        setRequest((prev) => {
          prev?.settle({ kind: 'cancelled' });
          return { title, settle };
        });
      }),
    [],
  );
  // Only this request's own sheet closes: a create that settles after its
  // sheet was dismissed must not close a newer one.
  const end = (result: CreateNoteResult) => {
    request?.settle(result);
    setRequest((current) => (current === request ? null : current));
  };
  const sheet = (
    <CreateSheet
      title={request?.title ?? null}
      api={api}
      online={online}
      claimStatus={claimStatus}
      openFile={openFile}
      onCreated={(created) => end({ kind: 'created', id: created.id, title: created.title })}
      // Mason's decision Q76 (batch 12): a duplicate title links the existing
      // note, `[[id:<id>][X]]`, and stays where the user was writing.
      existingVerb="Link to"
      onOpenExisting={(id, title) => end({ kind: 'created', id, title })}
      onClose={() => end({ kind: 'cancelled' })}
    />
  );
  return { createNote, sheet, creating: request !== null };
}
