import { classifyNoteType, type NoteType } from '@org-roam-pocket/org';

/** The notes root as a destination: the server's `folder: ''`. */
export const ROOT_FOLDER = '';
export const ROOT_LABEL = 'Notes root';

/** The folder a note file sits in (`''` for the notes root). */
export function folderOf(file: string): string {
  const slash = file.lastIndexOf('/');
  return slash < 0 ? '' : file.slice(0, slash);
}

export function fileNameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1);
}

/** The last segment of a folder path; the root reads "Notes root". */
export function leafOf(folder: string): string {
  return folder === ROOT_FOLDER ? ROOT_LABEL : folder.slice(folder.lastIndexOf('/') + 1);
}

/** Where a folder sits: its parent path, "in the notes root" for a top-level one, nothing for the root. */
export function parentLabel(folder: string): string {
  if (folder === ROOT_FOLDER) return '';
  const slash = folder.lastIndexOf('/');
  return slash < 0 ? 'in the notes root' : folder.slice(0, slash);
}

/** The folder as the user reads it ("Notes root", or its path). */
export function folderLabel(folder: string): string {
  return folder === ROOT_FOLDER ? ROOT_LABEL : folder;
}

/** The note's file path after a move into `folder`; the file name never changes. */
export function fileIn(file: string, folder: string): string {
  const name = fileNameOf(file);
  return folder === ROOT_FOLDER ? name : `${folder}/${name}`;
}

/** The destinations offered: the notes root, then every folder the server lists. */
export function choices(folders: readonly string[]): string[] {
  return [ROOT_FOLDER, ...folders];
}

/**
 * The folders whose path (or the root's label) contains every word of `query`,
 * case-insensitively, in the server's order.
 */
export function filterFolders(list: readonly string[], query: string): string[] {
  const words = query.toLowerCase().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [...list];
  return list.filter((folder) => {
    const hay = folderLabel(folder).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** The reading name of a note type, for the warning ("makes this a MOC"). */
const TYPE_NAME: Record<NoteType, string> = {
  moc: 'MOC',
  journal: 'journal note',
  person: 'person note',
  literature: 'literature note',
  note: 'note',
};
export const typeName = (type: NoteType): string => TYPE_NAME[type];

/**
 * The type the note would have in `folder` (note-index "Note type
 * classification": a file tag first, then the top-level folder). `tags` are the
 * note's tags; the server's answer after the move is the authority.
 */
export function typeIn(file: string, folder: string, tags: readonly string[]): NoteType {
  return classifyNoteType(fileIn(file, folder), tags);
}
