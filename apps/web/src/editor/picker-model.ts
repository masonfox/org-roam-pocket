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
  localDayId,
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
  return localDayId(now, -1);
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
 * "Recent and related" (spec "Default results", review decision 51 of
 * 2026-12-15). The note's parent MOC (its `#+parent`) and yesterday's journal
 * day have reserved places: they are always listed when they exist. The other
 * places, up to RECENT_RELATED_MAX rows in all, go to notes opened recently on
 * this device (newest first), then the notes the text already links to (in
 * text order). Order: parent MOC first, then recent, then linked, then
 * yesterday last. Each note once (a reserved note is not repeated as recent or
 * linked), the edited note left out, unknown IDs skipped. Only file nodes from
 * Recent (as Find's Recent); a linked heading node is listed as itself.
 */
export function recentAndRelated(input: RelatedInput): PickerRow[] {
  const byId = new Map<string, IndexNode>();
  for (const n of input.nodes) if (!byId.has(n.id)) byId.set(n.id, n);
  const seen = new Set<string>([input.noteId]);
  const take = (id: string | null, reason: RelatedReason): PickerRow | null => {
    if (id === null || seen.has(id)) return null;
    const node = byId.get(id);
    if (!node) return null;
    seen.add(id);
    return { node, reason };
  };
  const { parent, links } = linksOfText(input.text, input.file);
  const parentRow = take(parent, 'parent');
  const yesterdayRow = take(yesterdayId(input.now), 'yesterday');
  const room = RECENT_RELATED_MAX - (parentRow ? 1 : 0) - (yesterdayRow ? 1 : 0);
  const fill: PickerRow[] = [];
  const add = (id: string, reason: RelatedReason) => {
    if (fill.length >= room) return;
    const row = take(id, reason);
    if (row) fill.push(row);
  };
  for (const v of input.viewed) add(v.id, 'recent');
  for (const id of links) add(id, 'linked');
  return [...(parentRow ? [parentRow] : []), ...fill, ...(yesterdayRow ? [yesterdayRow] : [])];
}

/** The types each chip keeps. */
export function chipType(filter: SearchFilter): NoteType | null {
  return filter === 'All' ? null : FILTER_TYPES[filter];
}

/** What the picker's search needs besides the query. */
export interface PickerContext {
  /** Device-local now: lets `today` and `yesterday` find journal days (review decision 53). */
  now?: Date;
}

/** The nodes the picker searches: all but the edited note's own file node (review decision 57). */
export function pickerNodes(nodes: readonly IndexNode[], noteId?: string): readonly IndexNode[] {
  if (noteId === undefined) return nodes;
  return nodes.filter((n) => !(n.id === noteId && n.level === 0));
}

/**
 * Rows for a typed query or a chip: the batch 5 title and alias search,
 * narrowed to the chip. An empty query with a chip other than All lists that
 * type A to Z (as Find does); with All it gives [] (the picker shows "Recent
 * and related"). Journal days also match date text (`2026-12-10`, `2026-12`,
 * `today`, `yesterday`). `nodes` should already leave out the edited note
 * (`pickerNodes`). `exactTitle`: a row's title equals the query (case
 * ignored), so "Create note" is not offered (review decision 56).
 */
export function pickerResults(
  nodes: readonly IndexNode[],
  query: string,
  filter: SearchFilter,
  context: PickerContext = {},
): { rows: PickerRow[]; allCount: number; exactTitle: boolean } {
  const { results, counts } = titleSearch(nodes, query, filter, {
    ...(context.now ? { now: context.now } : {}),
  });
  const q = query.trim().toLowerCase();
  const exactTitle = q !== '' && results.some((m) => m.node.title.trim().toLowerCase() === q);
  return {
    rows: results.map((m) =>
      m.alias !== undefined ? { node: m.node, alias: m.alias } : { node: m.node },
    ),
    allCount: counts.All,
    exactTitle,
  };
}
