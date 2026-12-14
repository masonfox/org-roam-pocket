import { linkDisplayFormat } from './links';
import type { FileIndex, NoteIndex, RoamNode } from './indexer';
import { pyStrip } from './pycompat';

/** The app's note types (note-index spec, "Note type classification"). */
export type NoteType = 'journal' | 'person' | 'moc' | 'literature' | 'note';

/** File tag -> type, in priority order when a file carries several. */
const TYPE_BY_TAG: readonly (readonly [string, NoteType])[] = [
  ['journal', 'journal'],
  ['person', 'person'],
  ['moc', 'moc'],
  ['literature', 'literature'],
];

/** Top-level directory -> type (the template locations in note-creation and journal-today). */
const TYPE_BY_DIR: ReadonlyMap<string, NoteType> = new Map([
  ['journal', 'journal'],
  ['people', 'person'],
  ['maps', 'moc'],
  ['literature', 'literature'],
  ['permanent', 'note'],
]);

/** Classify a file by its file tags first, then its top-level directory, then default to note. */
export function classifyNoteType(file: string, fileTags: readonly string[]): NoteType {
  for (const [tag, type] of TYPE_BY_TAG) if (fileTags.includes(tag)) return type;
  const slash = file.indexOf('/');
  if (slash > 0) {
    const type = TYPE_BY_DIR.get(file.slice(0, slash));
    if (type) return type;
  }
  return 'note';
}

export interface Backlink {
  /** The linking node. */
  sourceId: string;
  sourceTitle: string;
  sourceType: NoteType;
  /** Text around the first link from this source, for journal sources only. */
  snippet?: string;
}

export const SNIPPET_MAX = 140;

/**
 * A short, single-line snippet of the text around a link: org links shown as
 * their descriptions, leading heading stars / list bullets dropped, and long
 * lines windowed around the link with ellipses. The result is at most `max`
 * UTF-16 units, ellipses included, and never splits a surrogate pair.
 */
export function snippetAround(
  lineText: string,
  start: number,
  end: number,
  max = SNIPPET_MAX,
): string {
  const before = linkDisplayFormat(lineText.slice(0, start));
  const link = linkDisplayFormat(lineText.slice(start, end));
  const after = linkDisplayFormat(lineText.slice(end));
  let text = before + link + after;
  let at = before.length;
  const lead = /^\s*(?:\*+\s+|[-+]\s+|\d+[.)]\s+)?/u.exec(text)?.[0].length ?? 0;
  text = text.slice(lead);
  at = Math.max(0, at - lead);
  text = text.replace(/\s+$/u, '');
  if (text.length <= max) return text;
  if (max < 3) return '…'.slice(0, Math.max(0, max));
  // Window of max - 2 units centred on the link; one ellipsis less at an edge.
  const inner = max - 2;
  let from = Math.max(0, at - Math.max(Math.floor((inner - link.length) / 2), 0));
  let to: number;
  if (from === 0) {
    to = max - 1;
  } else {
    to = from + inner;
    if (to >= text.length) {
      to = text.length;
      from = text.length - (max - 1);
    }
  }
  const unit = (i: number) => text.charCodeAt(i);
  const isLow = (i: number) => unit(i) >= 0xdc00 && unit(i) <= 0xdfff;
  const isHigh = (i: number) => unit(i) >= 0xd800 && unit(i) <= 0xdbff;
  if (from > 0 && isLow(from)) from++;
  if (to < text.length && isHigh(to - 1)) to--;
  return `${from > 0 ? '…' : ''}${pyStrip(text.slice(from, to))}${to < text.length ? '…' : ''}`;
}

/**
 * Backlinks per node id: every other node that links to it with an `id` link,
 * once per source (first occurrence), with the source's title and type and, for
 * journal sources, a snippet. Rows keep the index's link order.
 */
export function computeBacklinks(index: NoteIndex): Map<string, Backlink[]> {
  const nodeById = new Map<string, RoamNode>();
  for (const n of index.nodes) if (!nodeById.has(n.id)) nodeById.set(n.id, n);
  const fileByPath = new Map<string, FileIndex>(index.files.map((f) => [f.file, f]));
  const typeOf = (n: RoamNode) => classifyNoteType(n.file, fileByPath.get(n.file)?.fileTags ?? []);

  const out = new Map<string, Backlink[]>();
  const seen = new Set<string>();
  for (const l of index.links) {
    if (l.type !== 'id' || l.source === l.dest) continue;
    const target = nodeById.get(l.dest);
    const source = nodeById.get(l.source);
    if (!target || !source) continue;
    const key = `${l.dest}\u0000${l.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sourceType = typeOf(source);
    const row: Backlink = { sourceId: source.id, sourceTitle: source.title, sourceType };
    if (sourceType === 'journal') row.snippet = snippetAround(l.lineText, l.start, l.end);
    const rows = out.get(l.dest) ?? [];
    rows.push(row);
    out.set(l.dest, rows);
  }
  return out;
}

/** Type of every node, keyed by id (heading nodes take their file's type). */
export function nodeTypes(index: NoteIndex): Map<string, NoteType> {
  const fileByPath = new Map<string, FileIndex>(index.files.map((f) => [f.file, f]));
  return new Map(
    index.nodes.map((n) => [
      n.id,
      classifyNoteType(n.file, fileByPath.get(n.file)?.fileTags ?? []),
    ]),
  );
}
