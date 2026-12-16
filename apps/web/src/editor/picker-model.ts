/**
 * Task 7.1: what the link picker lists (specs/link-picker "Default results",
 * "Fuzzy search", "Type filters"). Pure: the picker component renders it.
 *
 * Typed queries reuse batch 5's client title and alias search
 * (`titleSearch` from packages/org): same normalisation, same ranking (exact,
 * prefix, word start, fuzzy; title before alias), same chip filtering. There is
 * no second ranker.
 */
import {
  FILTER_TYPES,
  indexFile,
  parseOrgDocument,
  titleSearch,
  type NoteType,
  type SearchFilter,
} from '@org-roam-pocket/org';
import type { IndexNode } from '../api/client';
import type { Viewed } from '../read/recent';

/** Rows in "Recent and related" at most (spec "Empty query"). */
export const RECENT_RELATED_MAX = 12;

/** Typed-query rows shown at first and added by each "Show more" (Find's page size). */
export const PICKER_PAGE = 50;

/** Why a row is in "Recent and related" (kept for tests and the review doc). */
export type RelatedReason = 'recent' | 'parent' | 'linked' | 'yesterday';

export interface PickerRow {
  node: IndexNode;
  /** The alias the query matched; the link's description then. */
  alias?: string;
  reason?: RelatedReason;
}

export interface RelatedInput {
  nodes: readonly IndexNode[];
  /** Notes opened on this device, newest first (the Recent list's store). */
  viewed: readonly Viewed[];
  /** The note being edited (left out of the list: a link to itself is not offered here). */
  noteId: string;
  /** Its file (relative path), for its own links. */
  file: string;
  /** The editor's current text: its `#+parent` and the links already in it. */
  text: string;
  /** Device-local "now", for yesterday's journal day. */
  now: Date;
}

/** `YYYY-MM-DD` of the device-local day before `now` (a journal day's ID). */
export function yesterdayId(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The ID link targets of the text, in order of first appearance, found with
 * the indexer's own rules (links in code, verbatim, comments and blocks are
 * skipped; `#+parent` counts). `parent` is the first link of `#+parent` when
 * it is an id link.
 */
export function linksOfText(
  text: string,
  file: string,
): { parent: string | null; links: string[] } {
  // The parent as the read view finds it (NoteHeader `parentOf`): the first
  // link of the file's `#+parent` keyword, when it is an id link. The
  // parser only reads `#+parent` where org would (not inside a block).
  let parent: string | null = null;
  try {
    const link = parseOrgDocument(text).parent?.find((n) => n.t === 'link');
    if (link?.t === 'link' && link.linkType === 'id') parent = link.target;
  } catch {
    parent = null;
  }
  // A Set keeps insertion order: first appearance, each target once.
  const links = new Set<string>();
  try {
    for (const l of indexFile(text, file).links) {
      if (l.type === 'id') links.add(l.dest);
    }
  } catch {
    // Text the indexer cannot read yet (mid-edit): no links from it.
  }
  return { parent, links: [...links] };
}

/**
 * "Recent and related" (spec "Default results"), in the spec's order: notes
 * opened recently on this device (newest first), the note's parent MOC (its
 * `#+parent`), the notes it already links to (in text order), then yesterday's
 * journal day. Each note once, the edited note left out, unknown IDs skipped,
 * at most RECENT_RELATED_MAX rows. Only file nodes from Recent (as Find's
 * Recent); a linked heading node is listed as itself.
 */
export function recentAndRelated(input: RelatedInput): PickerRow[] {
  const byId = new Map<string, IndexNode>();
  for (const n of input.nodes) if (!byId.has(n.id)) byId.set(n.id, n);
  const rows: PickerRow[] = [];
  const seen = new Set<string>([input.noteId]);
  const add = (id: string | null, reason: RelatedReason) => {
    if (id === null || seen.has(id) || rows.length >= RECENT_RELATED_MAX) return;
    const node = byId.get(id);
    if (!node) return;
    seen.add(id);
    rows.push({ node, reason });
  };
  const { parent, links } = linksOfText(input.text, input.file);
  for (const v of input.viewed) add(v.id, 'recent');
  add(parent, 'parent');
  for (const id of links) add(id, 'linked');
  add(yesterdayId(input.now), 'yesterday');
  return rows;
}

/** The types each chip keeps. */
export function chipType(filter: SearchFilter): NoteType | null {
  return filter === 'All' ? null : FILTER_TYPES[filter];
}

/**
 * Rows for a typed query or a chip: the batch 5 title and alias search,
 * narrowed to the chip. An empty query with a chip other than All lists that
 * type A to Z (as Find does); with All it gives [] (the picker shows "Recent
 * and related").
 */
export function pickerResults(
  nodes: readonly IndexNode[],
  query: string,
  filter: SearchFilter,
): { rows: PickerRow[]; allCount: number } {
  const { results, counts } = titleSearch(nodes, query, filter);
  return {
    rows: results.map((m) =>
      m.alias !== undefined ? { node: m.node, alias: m.alias } : { node: m.node },
    ),
    allCount: counts.All,
  };
}
