/**
 * Link a note to its parent MOC (task 12.1, spec `moc-linking`): pure text
 * functions, no I/O. The server applies them to both files in one commit; the
 * create flow applies them to a new note and its parent.
 *
 * Emacs (the maintainer's link-to-MOC command) is the reference. The spec pins
 * the lines written and where they go; the bytes it does not pin follow these
 * rules (decision record batch 12, open items 1 to 6):
 *
 * - New lines use the file's first line break (CRLF when that is CRLF).
 * - A line inserted after the last line of a file without a final line break
 *   gets that line break first; the inserted line then ends with one.
 * - Every byte not named here is kept.
 */
import { indexFile, parseTags } from './indexer';
import { sourceLines, lineEndingOf } from './journal';
import { orgIdLink } from './link-make';
import { parseOrgDocument, type Inline } from './render';

/** The tag that makes a note a map of content. */
export const MOC_TAG = 'moc';
/** A MOC directly under the root note. */
export const TOP_TAG = 'top';
/** A MOC under another MOC. */
export const NEST_TAG = 'nest';

/** The heading an entry goes under (spec "Target heading"). */
export const NOTES_HEADING = 'Notes';
export const ROOT_MOC_HEADING = 'Maps of Content';
export const ROOT_OTHER_HEADING = 'Other Higher-Order Notes';

/** A note as a link names it: its ID and title. */
export interface LinkTarget {
  id: string;
  title: string;
}

/**
 * `Notes` for every parent but the root note; under the root, `Maps of
 * Content` for a MOC and `Other Higher-Order Notes` for anything else.
 */
export function targetHeading(parentIsRoot: boolean, noteIsMoc: boolean): string {
  if (!parentIsRoot) return NOTES_HEADING;
  return noteIsMoc ? ROOT_MOC_HEADING : ROOT_OTHER_HEADING;
}

/**
 * True when the file's `#+filetags` hold `moc`, read as the indexer reads them
 * (every `#+filetags` line, below headings too; round 2, LA), so it agrees with
 * the server's MOC list.
 */
export function isMocText(text: string): boolean {
  return indexFile(text, 'note.org').fileTags.includes(MOC_TAG);
}

/** The ID the file's `#+parent` line links to (its first id link), or null. */
export function parentIdOf(text: string): string | null {
  const parent = parseOrgDocument(text).parent;
  const link = parent?.find(
    (n): n is Extract<Inline, { t: 'link' }> => n.t === 'link' && n.linkType === 'id',
  );
  return link ? link.target : null;
}

/** `#+parent: [[id:<ID>][<title>]]` (the description written as the link picker writes it). */
export function parentLine(moc: LinkTarget): string {
  return `#+parent: ${orgIdLink({ id: moc.id, description: moc.title })}`;
}

/** The header keyword lines (`#+title` and the like) before the first heading, by line number. */
function headerKeywords(text: string): { line: number; key: string }[] {
  const doc = parseOrgDocument(text);
  const out: { line: number; key: string }[] = [];
  for (const h of doc.hidden) {
    if (h.reason !== 'header') continue;
    const m = /^[ \t]*#\+([^:\s]+):/u.exec(doc.lines[h.from] ?? '');
    if (m) out.push({ line: h.from, key: (m[1] as string).toUpperCase() });
  }
  return out;
}

/** The file-level property drawer's last line (`:END:`), or -1 when the file has none. */
function drawerEnd(text: string): number {
  const doc = parseOrgDocument(text);
  const drawer = doc.hidden.find((h) => h.reason === 'properties' && h.from <= firstContent(doc));
  return drawer ? drawer.to - 1 : -1;
}

/** The first line that is not blank: a file-level drawer starts there. */
function firstContent(doc: { lines: string[] }): number {
  const i = doc.lines.findIndex((l) => l.trim() !== '');
  return i < 0 ? 0 : i;
}

/** `text` with `line` replaced by `next` (its line break kept). */
function replaceLine(text: string, line: number, next: string): string {
  const src = sourceLines(text)[line];
  if (!src) throw new Error('no such line');
  return text.slice(0, src.start) + next + text.slice(src.start + src.text.length);
}

/**
 * `text` with `lines` inserted after line `after` (-1: at the very start). A
 * last line without a line break gets one first.
 */
function insertAfter(text: string, after: number, lines: readonly string[]): string {
  const eol = lineEndingOf(text);
  const add = lines.map((l) => l + eol).join('');
  if (after < 0) return add + text;
  const src = sourceLines(text)[after];
  if (!src) throw new Error('no such line');
  const at = src.end;
  const head = text.slice(0, at);
  const sep = at === src.start + src.text.length ? eol : '';
  return head + sep + add + text.slice(at);
}

/**
 * Spec "Parent line": replaces the first `#+parent` header line in place;
 * otherwise inserts the line after the last of the `#+title`, `#+created` and
 * `#+filetags` lines; otherwise after the file's property drawer; otherwise
 * at the start of the file.
 */
export function setParentLine(text: string, moc: LinkTarget): string {
  const keys = headerKeywords(text);
  const line = parentLine(moc);
  const existing = keys.find((k) => k.key === 'PARENT');
  if (existing) return replaceLine(text, existing.line, line);
  const anchors = keys.filter((k) => ['TITLE', 'CREATED', 'FILETAGS'].includes(k.key));
  const after = anchors.length > 0 ? Math.max(...anchors.map((k) => k.line)) : drawerEnd(text);
  return insertAfter(text, after, [line]);
}

/**
 * Spec "Top and nest tag": for a note tagged `moc`, `top` under the root note
 * and `nest` under any other MOC, any earlier `top` or `nest` removed, the
 * other tags kept in order and the new tag last. As org-roam's
 * `org-roam-set-keyword` does, a rewritten `#+filetags` line's value is one
 * space and `:a:b:` (its `#+filetags:` as written). Every `#+filetags` line is
 * read, as the indexer reads them (round 1, KE; below the first heading too,
 * round 2, LA): a level tag is removed from
 * each line that has one, and the new tag goes once at the end of the last
 * line; a line with no level tag that is not the last is kept byte for byte.
 * A note without the `moc` tag is returned unchanged.
 */
export function setMocLevelTag(text: string, parentIsRoot: boolean): string {
  if (!isMocText(text)) return text;
  const tagLines = indexFile(text, 'note.org').fileTagLines;
  const lines = sourceLines(text);
  let out = text;
  // From the last line up, so earlier lines keep their offsets.
  for (let n = tagLines.length - 1; n >= 0; n--) {
    const line = tagLines[n] as number;
    const src = (lines[line] as { text: string }).text;
    const m = /^([ \t]*#\+[^:\s]+:)(.*)$/u.exec(src);
    if (!m) continue;
    const all = parseTags(m[2] as string);
    const tags = all.filter((t) => t !== TOP_TAG && t !== NEST_TAG);
    const last = n === tagLines.length - 1;
    if (!last && tags.length === all.length) continue;
    if (last) tags.push(parentIsRoot ? TOP_TAG : NEST_TAG);
    const next = tags.length > 0 ? `${m[1] as string} :${tags.join(':')}:` : (m[1] as string);
    if (next !== src) out = replaceLine(out, line, next);
  }
  return out;
}

/** The note's side of a link: its `#+parent` line, and `top` or `nest` for a MOC. */
export function linkNoteText(text: string, moc: LinkTarget, parentIsRoot: boolean): string {
  return setMocLevelTag(setParentLine(text, moc), parentIsRoot);
}

/** True when the MOC already holds an id link to `noteId` (as org-roam reads its links). */
export function mocLinksTo(mocText: string, noteId: string): boolean {
  return indexFile(mocText, 'moc.org').links.some((l) => l.type === 'id' && l.dest === noteId);
}

/** `- [[id:<ID>][<title>]]`. */
export function mocEntryLine(note: LinkTarget): string {
  return `- ${orgIdLink({ id: note.id, description: note.title })}`;
}

/**
 * Spec "Entry in the MOC": `- [[id:<note ID>][<note title>]]` at the end of
 * the first heading named `heading` (any level, its text without TODO keyword
 * or tags, as the read view shows it), after the last non-blank line of the
 * heading's own text, before any sub-heading (blank lines after it stay
 * after the entry). Without such a heading, a blank line, `* <heading>` and
 * the entry are appended at the end of the file (a file already ending with
 * a blank line gets no second one). When the MOC already links to the note,
 * the text is returned unchanged.
 */
export function addMocEntry(mocText: string, heading: string, note: LinkTarget): string {
  if (mocLinksTo(mocText, note.id)) return mocText;
  const entry = mocEntryLine(note);
  const doc = parseOrgDocument(mocText);
  const heads = doc.blocks.filter((b) => b.t === 'heading');
  const at = heads.findIndex((h) => h.t === 'heading' && h.keyword === null && h.text === heading);
  if (at < 0) {
    const eol = lineEndingOf(mocText);
    const lines = sourceLines(mocText);
    const last = lines.at(-1);
    const endsBlank = last !== undefined && last.text.trim() === '' && lines.length > 1;
    const start = mocText === '' || /[\r\n]$/u.test(mocText) ? mocText : mocText + eol;
    const blank = mocText === '' || endsBlank ? '' : eol;
    return `${start}${blank}* ${heading}${eol}${entry}${eol}`;
  }
  const h = heads[at] as { from: number };
  const next = heads[at + 1] as { from: number } | undefined;
  const end = next ? next.from : doc.lines.length;
  let last = h.from;
  for (let n = end - 1; n > h.from; n--) {
    if ((doc.lines[n] ?? '').trim() !== '') {
      last = n;
      break;
    }
  }
  return insertAfter(mocText, last, [entry]);
}

/** Both sides of linking `note` to `moc`: each file's new text (equal to its input when unchanged). */
export function linkTexts(
  input: { noteText: string; mocText: string },
  ids: { note: LinkTarget; moc: LinkTarget; parentIsRoot: boolean },
): { noteText: string; mocText: string } {
  const heading = targetHeading(ids.parentIsRoot, isMocText(input.noteText));
  return {
    noteText: linkNoteText(input.noteText, ids.moc, ids.parentIsRoot),
    mocText: addMocEntry(input.mocText, heading, ids.note),
  };
}

/**
 * What linking `note` to `moc` writes (spec "Missing entry repaired", Q155):
 * when the note's parent is already this MOC, only the MOC's missing entry
 * (the note unchanged), and `already-linked` when the MOC lists it too;
 * otherwise both sides as `linkTexts` makes them.
 */
export function linkPlan(
  input: { noteText: string; mocText: string },
  ids: { note: LinkTarget; moc: LinkTarget; parentIsRoot: boolean },
): { noteText: string; mocText: string } | 'already-linked' {
  if (parentIdOf(input.noteText) !== ids.moc.id) return linkTexts(input, ids);
  if (mocLinksTo(input.mocText, ids.note.id)) return 'already-linked';
  const heading = targetHeading(ids.parentIsRoot, isMocText(input.noteText));
  return { noteText: input.noteText, mocText: addMocEntry(input.mocText, heading, ids.note) };
}
