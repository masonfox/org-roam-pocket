/**
 * Task 7.3: "Create note “<query>”" from the link picker (specs/link-picker
 * "No match offers creation"). Note creation itself (template choice, the
 * create endpoint) is batch 8, so the picker takes the creation as an
 * injectable handler; until batch 8 wires the real one, the default stub says
 * so and creates nothing.
 */

/** How a creation ended. */
export type CreateNoteResult =
  /** The note exists: the picker inserts `[[id:<id>][<title>]]`. */
  | { kind: 'created'; id: string; title: string }
  /** The user left the template choice: nothing is inserted, the picker stays. */
  | { kind: 'cancelled' }
  /** Creation is not possible here (the batch 7 stub): the message is shown. */
  | { kind: 'unavailable'; message: string };

/** Opens note creation for the query (the would-be title) and settles once it ends. */
export type CreateNoteHandler = (title: string) => Promise<CreateNoteResult>;

export const CREATE_ARRIVES = 'Creating notes from the link picker arrives in batch 8.';

/** Spec "Offline creation". */
export const CREATE_NEEDS_CONNECTION = 'Creating notes needs a connection';

export const CREATE_FAILED = 'Could not create the note. Nothing was inserted.';

/** The default until batch 8: creates nothing and says when it arrives. */
export const createNoteStub: CreateNoteHandler = () =>
  Promise.resolve({ kind: 'unavailable', message: CREATE_ARRIVES });
