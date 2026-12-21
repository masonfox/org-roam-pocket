import type { NoteType } from '@org-roam-pocket/org';

/**
 * The move's words. The menu's reason is needed by the entry chunk; the rest
 * are the lazy overlay's, kept together so they read in one place.
 */
export const MOVE_NEEDS_CONNECTION = 'Moving needs a connection.';
export const MOVE_FOLDERS_FAILED = 'Could not load the folders.';
export const MOVE_NO_MATCH = 'No folder matches.';
export const MOVE_PICK_ANOTHER = 'Pick another folder.';
export const MOVE_LIST_REFRESHED = 'The list has been refreshed.';

export const MOVE_ONE_AT_A_TIME =
  'Another note is still being created, linked or moved. Nothing was sent. Try again when it is done.';
export const MOVE_FAILED = 'Could not move the note. Nothing was moved.';

/** What the sheet needs to know about the note it moves. */
export interface MovingNote {
  title: string;
  /** The file's path relative to the notes root. */
  file: string;
  tags: readonly string[];
  type: NoteType;
}
