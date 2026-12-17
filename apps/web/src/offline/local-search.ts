/**
 * Batch 11: full-text search over the device's copy of the notes, for Find
 * while offline (offline-queue "Offline read cache": notes can be searched
 * with no connection). The words are the server's (`searchQueryWords`:
 * the same "too short" rule, every word must appear, the last one as a
 * prefix); the ranking is simpler than the server's FTS5 (more matches
 * first, then the title), and the result has the server's shape.
 */
import {
  outlineOf,
  parseOrgDocument,
  searchQueryWords,
  sourceLines,
  type NoteType,
} from '@org-roam-pocket/org';
import type { SearchGroup, SearchHit, SearchResponse, SnippetSegment } from '../api/client';

/** A note file in the device's copy, with its file node. */
export interface CopiedNote {
  id: string;
  title: string;
  type: NoteType;
  file: string;
  text: string;
}

export const LOCAL_PAGE = 50;
const SNIPPET_CHARS = 140;

function wordRegex(words: readonly string[]): RegExp {
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  // Every word as a whole word start; the last may be a prefix (as the server's last term).
  return new RegExp(words.map(esc).join('|'), 'giu');
}

/** `line` cut around its first match, with every match marked. */
function snippetOf(line: string, re: RegExp): SnippetSegment[] {
  re.lastIndex = 0;
  const first = re.exec(line);
  const at = first?.index ?? 0;
  const from = Math.max(0, at - 40);
  const cut = line.slice(from, from + SNIPPET_CHARS);
  const text = (from > 0 ? '…' : '') + cut + (from + SNIPPET_CHARS < line.length ? '…' : '');
  const out: SnippetSegment[] = [];
  let last = 0;
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') break;
    if (m.index > last) out.push({ text: text.slice(last, m.index), mark: false });
    out.push({ text: m[0], mark: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), mark: false });
  return out;
}

/** Searches `notes` for `query`, one page of up to LOCAL_PAGE notes from `offset`. */
export function searchCopy(
  notes: readonly CopiedNote[],
  query: string,
  offset: number,
  rev: string | null,
): SearchResponse {
  const { words, tooShort } = searchQueryWords(query);
  if (tooShort || words.length === 0) {
    return { rev, query, total: 0, offset, groups: [], tooShort: true };
  }
  const re = wordRegex(words);
  const scored: { group: SearchGroup; score: number }[] = [];
  for (const n of notes) {
    const lower = n.text.normalize('NFKC').toLowerCase();
    if (!words.every((w) => lower.includes(w))) continue;
    const hits: SearchHit[] = [];
    // The read view's headings (review round 1, PN): the same parse, so a
    // hit's ordinal opens the heading the read view shows at that place.
    const headings = new Map(outlineOf(parseOrgDocument(n.text)).map((h, i) => [h.from, { h, i }]));
    let heading: string | null = null;
    let headingIx = -1;
    let score = 0;
    for (const [lineNo, { text: line }] of sourceLines(n.text).entries()) {
      const h = headings.get(lineNo);
      if (h) {
        heading = h.h.text;
        headingIx = h.i;
      }
      re.lastIndex = 0;
      const matches = line.normalize('NFKC').match(re)?.length ?? 0;
      if (matches === 0) continue;
      score += matches;
      if (hits.length < 3) {
        hits.push({ nodeId: n.id, heading, headingIx, snippet: snippetOf(line, re) });
      }
    }
    scored.push({
      group: { id: n.id, title: n.title, type: n.type, file: n.file, hits },
      score,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.group.title.localeCompare(b.group.title));
  return {
    rev,
    query,
    total: scored.length,
    offset,
    groups: scored.slice(offset, offset + LOCAL_PAGE).map((s) => s.group),
  };
}
